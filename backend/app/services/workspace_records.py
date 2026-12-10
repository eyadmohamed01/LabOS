from collections import defaultdict
from datetime import date, datetime, time, timedelta
from hashlib import sha256
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.workspace import CalendarEvent, EventAttendee, Person, Project, ProjectMember, Task
from app.schemas.workspace import EventInput, EventView, Offset, TaskCreate, TaskInput, TaskView
from app.services.workspace_access import WorkspaceAccess


def list_tasks(db: Session, workspace_id: str) -> list[Task]:
    return list(db.scalars(
        select(Task).where(Task.workspace_id == workspace_id)
        .order_by(Task.created_date.desc(), Task.id)
    ))


def list_events(db: Session, workspace_id: str) -> list[EventView]:
    attendees: dict[str, list[str]] = defaultdict(list)
    for event_id, person_id in db.execute(
        select(EventAttendee.event_id, EventAttendee.person_id)
        .where(EventAttendee.workspace_id == workspace_id)
        .order_by(EventAttendee.person_id)
    ):
        attendees[event_id].append(person_id)
    return [
        event_view(event, attendees[event.id])
        for event in db.scalars(
            select(CalendarEvent).where(CalendarEvent.workspace_id == workspace_id)
            .order_by(CalendarEvent.date, CalendarEvent.time, CalendarEvent.id)
        )
    ]


def list_people(db: Session, workspace_id: str) -> list[Person]:
    return list(db.scalars(
        select(Person).where(Person.workspace_id == workspace_id).order_by(Person.name, Person.id)
    ))


def active_projects(db: Session, workspace_id: str) -> list[tuple[Project, list[str]]]:
    members: dict[str, list[str]] = defaultdict(list)
    for project_id, person_id in db.execute(
        select(ProjectMember.project_id, ProjectMember.person_id)
        .where(ProjectMember.workspace_id == workspace_id).order_by(ProjectMember.person_id)
    ):
        members[project_id].append(person_id)
    return [
        (project, members[project.id])
        for project in db.scalars(
            select(Project).where(Project.workspace_id == workspace_id, Project.active.is_(True))
            .order_by(Project.name, Project.id)
        )
    ]


def task_view(task: Task) -> TaskView:
    return TaskView.model_validate(
        {
            **{name: getattr(task, name) for name in TaskView.model_fields if name != "offset"},
            "offset": (
                {"amount": task.offset_amount, "unit": task.offset_unit}
                if task.offset_amount is not None else None
            ),
        }
    )


def event_view(event: CalendarEvent, attendee_ids: list[str] | list[UUID]) -> EventView:
    return EventView.model_validate(
        {
            **{name: getattr(event, name) for name in EventView.model_fields if name != "attendee_ids"},
            "attendee_ids": attendee_ids,
        }
    )


def offset_date(start: date, amount: int, unit: str) -> date:
    if unit == "calendar-days":
        return start + timedelta(days=amount)
    direction = timedelta(days=1 if amount >= 0 else -1)
    remaining = abs(amount)
    while remaining:
        start += direction
        if start.weekday() < 5:
            remaining -= 1
    return start


def effective_deadline(event: CalendarEvent, offset: Offset) -> tuple[date, time | None]:
    try:
        return offset_date(event.date, offset.amount, offset.unit), event.time
    except OverflowError:
        raise HTTPException(422, "Relative deadline is outside the supported date range") from None


def _find(db: Session, model, workspace_id: str, record_id: str, *, lock: bool = False):
    query = select(model).where(model.workspace_id == workspace_id, model.id == record_id)
    return db.scalar(query.with_for_update() if lock else query)


def _require_people(db: Session, workspace_id: str, ids: set[str]) -> None:
    if not ids:
        return
    found = set(db.scalars(
        select(Person.id).where(Person.workspace_id == workspace_id, Person.id.in_(ids))
    ))
    if found != ids:
        raise HTTPException(422, "A referenced person is not available in this workspace")


def _require_project(db: Session, workspace_id: str, project_id: str | None) -> None:
    if project_id is not None and _find(db, Project, workspace_id, project_id) is None:
        raise HTTPException(422, "The project is not available in this workspace")


def _set_task_fields(db: Session, access: WorkspaceAccess, task: Task, payload: TaskInput) -> None:
    fields = payload.model_dump(exclude={"owner_id", "offset", "request_id", "source"})
    for key, value in fields.items():
        if isinstance(value, UUID):
            fields[key] = str(value)
    owner_id = str(payload.owner_id) if payload.owner_id else (task.owner_id or access.person_id)
    _require_people(db, access.id, {id for id in (owner_id, fields["requester_id"], fields["related_person_id"]) if id})
    _require_project(db, access.id, fields["project_id"])
    if fields["blocks_id"] is not None:
        milestone = _find(db, Task, access.id, fields["blocks_id"])
        if milestone is None or not milestone.milestone or milestone.id == task.id:
            raise HTTPException(422, "Tasks must block a different milestone in this workspace")
    if fields["event_id"] is not None:
        event = _find(db, CalendarEvent, access.id, fields["event_id"], lock=True)
        if event is None:
            raise HTTPException(422, "The event is not available in this workspace")
        if payload.offset is not None:
            fields["due_date"], fields["due_time"] = effective_deadline(event, payload.offset)
    for key, value in fields.items():
        setattr(task, key, value)
    task.owner_id = owner_id
    task.offset_amount = payload.offset.amount if payload.offset is not None else None
    task.offset_unit = payload.offset.unit if payload.offset is not None else None


def _previous_request(db: Session, access: WorkspaceAccess, key: str | None, fingerprint: str) -> Task | None:
    if key is None:
        return None
    existing = db.scalar(select(Task).where(
        Task.workspace_id == access.id, Task.created_by_id == access.person_id, Task.request_id == key
    ))
    if existing is not None and existing.request_fingerprint != fingerprint:
        raise HTTPException(409, "This request ID was already used for a different task")
    return existing


def create_task(db: Session, access: WorkspaceAccess, payload: TaskCreate) -> TaskView:
    access.require_write()
    key = str(payload.request_id) if payload.request_id else None
    fingerprint = sha256(payload.model_dump_json(exclude={"request_id"}).encode()).hexdigest()
    existing = _previous_request(db, access, key, fingerprint)
    if existing is not None:
        return task_view(existing)
    task = Task(
        workspace_id=access.id,
        owner_id=access.person_id,
        created_by_id=access.person_id,
        created_date=datetime.now(ZoneInfo(access.workspace.timezone)).date(),
        source=payload.source,
        request_id=key,
        request_fingerprint=fingerprint if key else None,
    )
    _set_task_fields(db, access, task, payload)
    db.add(task)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _previous_request(db, access, key, fingerprint)
        if existing is None:
            raise
        return task_view(existing)
    return task_view(task)


def edit_task(db: Session, access: WorkspaceAccess, task_id: str, payload: TaskInput) -> TaskView:
    access.require_write()
    # Event writers acquire the event row before any affected task row.
    if payload.event_id is not None:
        _find(db, CalendarEvent, access.id, str(payload.event_id), lock=True)
    task = _find(db, Task, access.id, task_id, lock=True)
    if task is None:
        raise HTTPException(404, "Task not found")
    _set_task_fields(db, access, task, payload)
    db.commit()
    return task_view(task)


def edit_task_status(db: Session, access: WorkspaceAccess, task_id: str, status: str) -> TaskView:
    access.require_write()
    task = _find(db, Task, access.id, task_id, lock=True)
    if task is None:
        raise HTTPException(404, "Task not found")
    task.status = status
    db.commit()
    return task_view(task)


def _linked_tasks(db: Session, access: WorkspaceAccess, event: CalendarEvent) -> list[Task]:
    return list(db.scalars(
        select(Task).where(Task.workspace_id == access.id, Task.event_id == event.id)
        .order_by(Task.id).with_for_update()
    ))


def save_event(
    db: Session, access: WorkspaceAccess, payload: EventInput, event_id: str | None = None
) -> EventView:
    access.require_write()
    event = _find(db, CalendarEvent, access.id, event_id, lock=True) if event_id else None
    if event_id is not None and event is None:
        raise HTTPException(404, "Event not found")
    attendee_ids = [str(id) for id in payload.attendee_ids]
    _require_people(db, access.id, set(attendee_ids))
    project_id = str(payload.project_id) if payload.project_id else None
    _require_project(db, access.id, project_id)
    if event is None:
        event = CalendarEvent(workspace_id=access.id)
        db.add(event)
    for key, value in payload.model_dump(exclude={"attendee_ids", "project_id"}).items():
        setattr(event, key, value)
    event.project_id = project_id
    db.flush()
    db.execute(delete(EventAttendee).where(
        EventAttendee.workspace_id == access.id, EventAttendee.event_id == event.id
    ))
    db.add_all(
        EventAttendee(workspace_id=access.id, event_id=event.id, person_id=person_id)
        for person_id in attendee_ids
    )
    if event_id is not None:
        for task in _linked_tasks(db, access, event):
            if task.offset_amount is not None:
                task.due_date, task.due_time = effective_deadline(
                    event, Offset(amount=task.offset_amount, unit=task.offset_unit)
                )
    db.commit()
    return event_view(event, attendee_ids)


def delete_event(db: Session, access: WorkspaceAccess, event_id: str) -> None:
    access.require_write()
    event = _find(db, CalendarEvent, access.id, event_id, lock=True)
    if event is None:
        raise HTTPException(404, "Event not found")
    for task in _linked_tasks(db, access, event):
        task.event_id = None
        task.offset_amount = None
        task.offset_unit = None
    db.flush()
    db.execute(delete(EventAttendee).where(
        EventAttendee.workspace_id == access.id, EventAttendee.event_id == event.id
    ))
    db.delete(event)
    db.commit()

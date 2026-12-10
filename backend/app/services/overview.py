from collections import Counter
from datetime import UTC, date, datetime, time, timedelta
from itertools import combinations
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.schemas.overview import (
    ActiveProject, ActiveProjectsPanel, AssigneeCount, AttentionCounts, AttentionItem,
    AttentionPanel, CalendarConflictDetails, ConflictEvent, MilestoneSummary,
    OverviewResponse, PersonSummary, PriorityCounts, SourceAvailability, SourceReference,
    TimelineItem, TimelinePanel, WorkMetrics,
)
from app.services.overview_readers import (
    CalendarConflictRead, CalendarOccurrenceRead, CalendarRead, OverviewReadScope,
    PersonRead, ProjectRead, TaskRead,
)
from app.services.workspace_access import WorkspaceAccess
from app.services.workspace_records import active_projects, list_events, list_people, list_tasks

PRIORITIES = {"high": 0, "normal": 1, "low": 2}
ACTIVE = {"open", "in-progress"}
OVERVIEW_LIMIT = 50


def _minutes(value: time) -> int:
    return value.hour * 60 + value.minute


def _conflicts(events: list[CalendarOccurrenceRead], scope: OverviewReadScope) -> list[CalendarConflictRead]:
    timed = [
        event for event in events
        if event.kind == "meeting" and event.time is not None
        and scope.viewer_person_id in event.attendee_ids
    ]
    conflicts = []
    for left, right in combinations(timed, 2):
        if left.date != right.date:
            continue
        left_end = _minutes(left.end_time) if left.end_time else _minutes(left.time) + 60
        right_end = _minutes(right.end_time) if right.end_time else _minutes(right.time) + 60
        if _minutes(left.time) < right_end and _minutes(right.time) < left_end:
            first, second = sorted((left, right), key=lambda event: event.id)
            conflicts.append(CalendarConflictRead(
                workspace_id=scope.workspace_id,
                id=f"{first.id}:{second.id}",
                details=CalendarConflictDetails(
                    events=tuple(ConflictEvent(id=event.id, title=event.title) for event in (first, second)),
                    assumed_end=left.end_time is None or right.end_time is None,
                ),
            ))
    return conflicts


class WorkspaceReaders:
    def __init__(self, db: Session):
        self.db = db

    def read_tasks(self, scope: OverviewReadScope) -> list[TaskRead]:
        return [
            TaskRead.model_validate(task, from_attributes=True)
            for task in list_tasks(self.db, scope.workspace_id)
        ]

    def read_calendar(self, scope: OverviewReadScope) -> CalendarRead:
        events = [
            CalendarOccurrenceRead(workspace_id=scope.workspace_id, **event.model_dump(mode="json"))
            for event in list_events(self.db, scope.workspace_id)
        ]
        return CalendarRead(occurrences=events, conflicts=_conflicts(events, scope))

    def read_active_projects(self, scope: OverviewReadScope) -> list[ProjectRead]:
        return [
            ProjectRead(
                **{field: getattr(project, field) for field in ProjectRead.model_fields if field != "member_ids"},
                member_ids=member_ids,
            )
            for project, member_ids in active_projects(self.db, scope.workspace_id)
        ]

    def read_people(self, scope: OverviewReadScope, person_ids: frozenset[str]) -> list[PersonRead]:
        return [
            PersonRead.model_validate(person, from_attributes=True)
            for person in list_people(self.db, scope.workspace_id) if person.id in person_ids
        ]


def _overdue(task: TaskRead, today: date, now: time) -> bool:
    return bool(task.due_date and (
        task.due_date < today or (task.due_date == today and task.due_time and task.due_time < now)
    ))


def _working_days_since(start: date, today: date) -> int:
    days = max((today - start).days, 0)
    weeks, remainder = divmod(days, 7)
    return weeks * 5 + sum((start.weekday() + slot) % 7 < 5 for slot in range(1, remainder + 1))


def _attention(
    tasks: list[TaskRead], conflicts: list[CalendarConflictRead], viewer: str, today: date, now: time,
) -> list[AttentionItem]:
    items = []
    for task in tasks:
        late = _overdue(task, today, now)
        waiting_since = task.last_contact_date or task.created_date
        threshold = 5 if task.follow_up_after_days is None else task.follow_up_after_days
        if task.owner_id == viewer and late:
            kind = "overdue"
        elif (
            task.requester_id == viewer and task.owner_id != viewer
            and (task.due_date is None or late)
            and _working_days_since(waiting_since, today) > threshold
        ):
            kind = "follow-up"
        elif task.source == "capture":
            kind = "capture"
        else:
            continue
        items.append(AttentionItem(
            source=SourceReference(kind="task", id=task.id), kind=kind,
            title=task.title, description=task.description, project_id=task.project_id,
            owner_id=task.owner_id, requester_id=task.requester_id, priority=task.priority,
            due_date=task.due_date, due_time=task.due_time,
            waiting_since=waiting_since if kind == "follow-up" else None,
        ))
    for conflict in conflicts:
        first, second = conflict.details.events
        items.append(AttentionItem(
            source=SourceReference(kind="calendar-conflict", id=conflict.id), kind="calendar",
            title=f"{first.title} overlaps {second.title}", description="",
            conflict=conflict.details,
        ))
    rank = {"overdue": 0, "calendar": 1, "follow-up": 2, "capture": 3}
    return sorted(items, key=lambda item: (
        rank[item.kind], PRIORITIES[item.priority or "normal"], item.due_date or date.max, item.source.id
    ))


def _timeline(
    tasks: list[TaskRead], events: list[CalendarOccurrenceRead], viewer: str, today: date, now: time,
) -> list[TimelineItem]:
    rows = [
        TimelineItem(
            source=SourceReference(kind="calendar-event", id=event.id),
            **event.model_dump(exclude={"workspace_id", "id"}),
        )
        for event in events if event.date >= today
    ]
    by_id = {event.id: event for event in events}
    for task in tasks:
        if task.due_date is None or task.owner_id != viewer or _overdue(task, today, now):
            continue
        linked = by_id.get(task.event_id)
        if linked and task.due_date == linked.date and task.due_time == linked.time and not task.milestone:
            continue
        rows.append(TimelineItem(
            source=SourceReference(kind="task", id=task.id), kind="milestone" if task.milestone else "deadline",
            title=task.title, description=task.description, project_id=task.project_id,
            date=task.due_date, time=task.due_time, attendee_ids=[],
        ))
    return sorted(rows, key=lambda item: (item.date, item.time or time.max, item.source.kind, item.source.id))


def _project_rows(
    projects: list[ProjectRead], tasks: list[TaskRead], today: date, now: time,
) -> list[ActiveProject]:
    rows = []
    for project in projects:
        linked = [task for task in tasks if task.project_id == project.id]
        milestone = min(
            (task for task in linked if task.milestone and task.due_date and task.due_date >= today),
            key=lambda task: (task.due_date, task.due_time or time.max, task.id), default=None,
        )
        rows.append(ActiveProject(
            **project.model_dump(exclude={"workspace_id"}),
            open_tasks=len(linked), overdue_tasks=sum(_overdue(task, today, now) for task in linked),
            next_milestone=MilestoneSummary(
                task_id=milestone.id, title=milestone.title, due_date=milestone.due_date,
            ) if milestone else None,
        ))
    return rows


def build_overview(db: Session, access: WorkspaceAccess, as_of: datetime | None = None) -> OverviewResponse:
    scope = OverviewReadScope(
        workspace_id=access.id, viewer_person_id=access.person_id,
        as_of=as_of or datetime.now(UTC), timezone=access.workspace.timezone,
    )
    local = scope.as_of.astimezone(ZoneInfo(scope.timezone))
    today, now = local.date(), local.time()
    reader = WorkspaceReaders(db)
    tasks = reader.read_tasks(scope)
    calendar = reader.read_calendar(scope)
    projects = reader.read_active_projects(scope)
    person_ids = {scope.viewer_person_id}
    for task in tasks:
        person_ids.add(task.owner_id)
        if task.requester_id:
            person_ids.add(task.requester_id)
    for project in projects:
        person_ids.update(project.member_ids)
    for event in calendar.occurrences:
        person_ids.update(event.attendee_ids)
    people = reader.read_people(scope, frozenset(person_ids))
    for records in (tasks, calendar.occurrences, calendar.conflicts, projects, people):
        scope.check_records(records)
    active = [task for task in tasks if task.status in ACTIVE]
    attention = _attention(active, list(calendar.conflicts), scope.viewer_person_id, today, now)
    timeline = _timeline(active, list(calendar.occurrences), scope.viewer_person_id, today, now)
    deadlines = [
        item for item in timeline if item.kind != "meeting"
        and (item.date > today or item.time is None or item.time >= now)
    ]
    attention_counts = Counter(item.kind for item in attention)
    priority_counts = Counter(task.priority or "normal" for task in active)
    owners = Counter(task.owner_id for task in active)
    project_rows = _project_rows(projects, active, today, now)
    return OverviewResponse(
        workspace_id=scope.workspace_id, timezone=scope.timezone, as_of=scope.as_of,
        sources=SourceAvailability(tasks="ready", calendar="ready", projects="ready", people="ready"),
        people=[PersonSummary.model_validate(person.model_dump(exclude={"workspace_id"})) for person in people],
        attention=AttentionPanel(
            items=attention[:OVERVIEW_LIMIT],
            counts_by_kind=AttentionCounts(
                overdue=attention_counts["overdue"], follow_up=attention_counts["follow-up"],
                calendar=attention_counts["calendar"], capture=attention_counts["capture"],
            ),
        ),
        timeline=TimelinePanel(
            items=timeline[:OVERVIEW_LIMIT], next_deadline=deadlines[0] if deadlines else None,
            today_count=sum(item.date == today for item in timeline),
        ),
        metrics=WorkMetrics(
            open_tasks=len(active), deadlines_next_7_days=sum(
                item.date < today + timedelta(days=7) for item in deadlines
            ),
            open_by_priority=PriorityCounts(**{key: priority_counts[key] for key in PRIORITIES}),
            open_by_assignee=[
                AssigneeCount(owner_id=id, count=count) for id, count in sorted(owners.items())
            ],
        ),
        active_projects=ActiveProjectsPanel(items=project_rows[:OVERVIEW_LIMIT], total=len(project_rows)),
    )

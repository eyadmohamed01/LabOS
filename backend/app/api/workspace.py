from uuid import UUID

from fastapi import APIRouter, Response

from app.schemas.overview import OverviewResponse, PersonSummary
from app.schemas.workspace import EventInput, EventView, TaskCreate, TaskInput, TaskStatusEdit, TaskView, WorkspaceView
from app.services.overview import build_overview
from app.services.workspace_access import Access, Actor, Database, WorkspaceAccess, actor_memberships
from app.services.workspace_records import (
    create_task, delete_event, edit_task, edit_task_status, list_events, list_people, list_tasks, save_event, task_view,
)

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


@router.get("", response_model=list[WorkspaceView])
def workspaces(actor: Actor, db: Database) -> list[WorkspaceView]:
    return [
        WorkspaceAccess(workspace, member).view()
        for workspace, member in db.execute(actor_memberships(db, actor))
    ]


@router.get("/{workspace_id}/overview", response_model=OverviewResponse)
def overview(access: Access, db: Database, response: Response) -> OverviewResponse:
    response.headers["Cache-Control"] = "private, no-store"
    return build_overview(db, access)


@router.get("/{workspace_id}/people", response_model=list[PersonSummary])
def people(access: Access, db: Database) -> list[PersonSummary]:
    return [
        PersonSummary.model_validate(person, from_attributes=True)
        for person in list_people(db, access.id)
    ]


@router.get("/{workspace_id}/tasks", response_model=list[TaskView])
def tasks(access: Access, db: Database) -> list[TaskView]:
    return [task_view(task) for task in list_tasks(db, access.id)]


@router.post("/{workspace_id}/tasks", response_model=TaskView, status_code=201)
def add_task(payload: TaskCreate, access: Access, db: Database) -> TaskView:
    return create_task(db, access, payload)


@router.put("/{workspace_id}/tasks/{task_id}", response_model=TaskView)
def update_task(task_id: UUID, payload: TaskInput, access: Access, db: Database) -> TaskView:
    return edit_task(db, access, str(task_id), payload)


@router.patch("/{workspace_id}/tasks/{task_id}/status", response_model=TaskView)
def update_status(task_id: UUID, payload: TaskStatusEdit, access: Access, db: Database) -> TaskView:
    return edit_task_status(db, access, str(task_id), payload.status)


@router.get("/{workspace_id}/events", response_model=list[EventView])
def events(access: Access, db: Database) -> list[EventView]:
    return list_events(db, access.id)


@router.post("/{workspace_id}/events", response_model=EventView, status_code=201)
def add_event(payload: EventInput, access: Access, db: Database) -> EventView:
    return save_event(db, access, payload)


@router.put("/{workspace_id}/events/{event_id}", response_model=EventView)
def update_event(event_id: UUID, payload: EventInput, access: Access, db: Database) -> EventView:
    return save_event(db, access, payload, str(event_id))


@router.delete("/{workspace_id}/events/{event_id}", status_code=204)
def remove_event(event_id: UUID, access: Access, db: Database) -> None:
    delete_event(db, access, str(event_id))

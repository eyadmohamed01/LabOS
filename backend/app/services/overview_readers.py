from collections.abc import Iterable, Sequence
from typing import Literal, Protocol, Self

from pydantic import BaseModel, model_validator

from app.schemas.overview import (
    CalendarConflictDetails,
    CalendarDate,
    Count,
    EntityId,
    Instant,
    LocalTime,
    PersonSummary,
    Priority,
    TimelineKind,
    Timezone,
)


class WorkspaceRecord(BaseModel):
    workspace_id: EntityId
    id: EntityId


class OverviewReadScope(BaseModel):
    workspace_id: EntityId
    viewer_person_id: EntityId
    as_of: Instant
    timezone: Timezone

    def check_records(self, records: Iterable[WorkspaceRecord]) -> None:
        """Reject a foreign workspace before projecting or aggregating reader results."""
        if any(record.workspace_id != self.workspace_id for record in records):
            raise ValueError("Overview reader returned a record from another workspace")


class TaskRead(WorkspaceRecord):
    title: str
    description: str
    owner_id: EntityId
    requester_id: EntityId | None = None
    status: Literal["open", "in-progress", "completed", "cancelled"]
    source: Literal["manual", "capture", "calendar", "suggestion"]
    priority: Priority | None = None
    project_id: EntityId | None = None
    event_id: EntityId | None = None
    due_date: CalendarDate | None = None
    due_time: LocalTime | None = None
    created_date: CalendarDate
    last_contact_date: CalendarDate | None = None
    follow_up_after_days: Count | None = None
    milestone: bool

    @model_validator(mode="after")
    def check_deadline(self) -> Self:
        if self.due_time is not None and self.due_date is None:
            raise ValueError("a timed task needs a due date")
        return self


class CalendarOccurrenceRead(WorkspaceRecord):
    kind: TimelineKind
    title: str
    description: str
    date: CalendarDate
    time: LocalTime | None = None
    end_time: LocalTime | None = None
    location: str | None = None
    project_id: EntityId | None = None
    attendee_ids: list[EntityId]


class CalendarConflictRead(WorkspaceRecord):
    details: CalendarConflictDetails


class CalendarRead(BaseModel):
    occurrences: Sequence[CalendarOccurrenceRead]
    conflicts: Sequence[CalendarConflictRead]


class ProjectRead(WorkspaceRecord):
    code: str
    name: str
    description: str
    discipline: str
    status: Literal["on-track", "needs-attention"]
    phase: str
    due_date: CalendarDate | None = None
    member_ids: list[EntityId]


class PersonRead(WorkspaceRecord, PersonSummary):
    pass


# Readers receive a server-derived scope and apply their domain's read policy.
# None means unavailable. A result containing no records is a successful empty read.
class TaskReader(Protocol):
    def read_tasks(self, scope: OverviewReadScope) -> Sequence[TaskRead] | None:
        """Return authorized tasks with effective deadlines and stable domain IDs."""
        ...


class CalendarReader(Protocol):
    def read_calendar(self, scope: OverviewReadScope) -> CalendarRead | None:
        """Return visible occurrences and conflicts for the viewer."""
        ...


class ProjectReader(Protocol):
    def read_active_projects(self, scope: OverviewReadScope) -> Sequence[ProjectRead] | None:
        """Return visible active projects and their member IDs."""
        ...


class PersonReader(Protocol):
    def read_people(
        self, scope: OverviewReadScope, person_ids: frozenset[EntityId]
    ) -> Sequence[PersonRead] | None:
        """Resolve the requested IDs to display-only people visible to the viewer."""
        ...

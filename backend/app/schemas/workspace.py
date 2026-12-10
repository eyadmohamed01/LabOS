from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from app.schemas.overview import CalendarDate, LocalTime, OverviewSchema, Priority, TimelineKind, Timezone

TaskStatus = Literal["open", "in-progress", "completed", "cancelled"]
TaskSource = Literal["manual", "capture", "calendar", "suggestion"]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Description = Annotated[str, Field(max_length=10000)]


class WorkspaceView(OverviewSchema):
    id: UUID
    name: str
    timezone: Timezone
    person_id: UUID
    role: Literal["owner", "editor", "viewer"]


class Offset(OverviewSchema):
    amount: Annotated[int, Field(ge=-366, le=366)]
    unit: Literal["calendar-days", "working-days"]


class TaskFields(OverviewSchema):
    title: Title
    description: Description = ""
    requester_id: UUID | None = None
    related_person_id: UUID | None = None
    project_id: UUID | None = None
    event_id: UUID | None = None
    blocks_id: UUID | None = None
    course_id: Annotated[str, Field(max_length=120)] | None = None
    due_date: CalendarDate | None = None
    due_time: LocalTime | None = None
    last_contact_date: CalendarDate | None = None
    follow_up_after_days: Annotated[int, Field(ge=0, le=366)] | None = None
    offset: Offset | None = None
    status: TaskStatus = "open"
    priority: Priority | None = None
    milestone: bool = False

    @model_validator(mode="after")
    def check_deadline(self) -> Self:
        if self.due_time is not None and self.due_date is None:
            raise ValueError("A timed deadline needs a date")
        if self.offset is not None and self.event_id is None:
            raise ValueError("A relative deadline needs a calendar event")
        return self


class TaskInput(TaskFields):
    owner_id: UUID | None = None


class TaskCreate(TaskInput):
    source: TaskSource = "manual"
    request_id: UUID | None = None


class TaskView(TaskFields):
    id: UUID
    owner_id: UUID
    created_by_id: UUID
    created_date: CalendarDate
    source: TaskSource


class TaskStatusEdit(OverviewSchema):
    status: TaskStatus


class EventInput(OverviewSchema):
    kind: TimelineKind = "meeting"
    title: Title
    description: Description = ""
    date: CalendarDate
    time: LocalTime | None = None
    end_time: LocalTime | None = None
    location: Annotated[str, Field(max_length=200)] | None = None
    project_id: UUID | None = None
    attendee_ids: list[UUID] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def check_occurrence(self) -> Self:
        if self.end_time is not None and (self.time is None or self.time >= self.end_time):
            raise ValueError("A same-day end time must follow the start time")
        if len(set(self.attendee_ids)) != len(self.attendee_ids):
            raise ValueError("Attendees must be unique")
        return self


class EventView(EventInput):
    id: UUID

from collections import Counter
from datetime import UTC, date, datetime, time
from re import fullmatch
from typing import Annotated, Literal, Self
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    PlainSerializer,
    StringConstraints,
    WithJsonSchema,
    model_validator,
)
from pydantic.alias_generators import to_camel

EntityId = Annotated[str, StringConstraints(strict=True, pattern=r"^\S+$")]
Count = Annotated[int, Field(strict=True, ge=0)]
Priority = Literal["high", "normal", "low"]
AttentionKind = Literal["overdue", "follow-up", "calendar", "capture"]
TimelineKind = Literal["meeting", "deadline", "milestone"]
SourceStatus = Literal["ready", "unavailable"]

_DATE_PATTERN = r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
_TIME_PATTERN = r"(?:[01][0-9]|2[0-3]):[0-5][0-9]"
_INSTANT_PATTERN = (
    rf"{_DATE_PATTERN}T{_TIME_PATTERN}:[0-5][0-9](?:\.[0-9]{{1,6}})?"
    rf"(?:Z|[+-]{_TIME_PATTERN})"
)


def _require_date(value: object) -> object:
    if type(value) is not date and not (
        isinstance(value, str) and fullmatch(_DATE_PATTERN, value)
    ):
        raise ValueError("use a calendar date in YYYY-MM-DD format")
    return value


def _require_local_time(value: object) -> object:
    if isinstance(value, time):
        if value.tzinfo is None and value.second == 0 and value.microsecond == 0:
            return value
    elif isinstance(value, str) and fullmatch(_TIME_PATTERN, value):
        return value
    raise ValueError("use a local time in HH:MM format")


def _require_instant(value: object) -> object:
    if not isinstance(value, datetime) and not (
        isinstance(value, str) and fullmatch(_INSTANT_PATTERN, value)
    ):
        raise ValueError("use an RFC 3339 timestamp with an offset")
    return value


def _as_utc(value: datetime) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError as error:
        raise ValueError("timestamp is outside the UTC datetime range") from error


def _require_timezone(value: str) -> str:
    if value in ("localtime", "posixrules") or value.startswith(("posix/", "right/")):
        raise ValueError("use an IANA timezone such as Europe/Berlin")
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as error:
        raise ValueError("use an IANA timezone such as Europe/Berlin") from error
    return value


CalendarDate = Annotated[date, BeforeValidator(_require_date)]
LocalTime = Annotated[
    time,
    BeforeValidator(_require_local_time),
    PlainSerializer(lambda value: value.isoformat(timespec="minutes"), return_type=str),
    WithJsonSchema({"type": "string", "pattern": f"^{_TIME_PATTERN}$"}),
]
Instant = Annotated[
    AwareDatetime, BeforeValidator(_require_instant), AfterValidator(_as_utc)
]
Timezone = Annotated[str, AfterValidator(_require_timezone)]


class OverviewSchema(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


class SourceReference(OverviewSchema):
    kind: Literal["task", "calendar-event", "calendar-conflict"]
    id: EntityId


class PersonSummary(OverviewSchema):
    id: EntityId
    name: str
    initials: str
    avatar_url: str | None = None


class SourceAvailability(OverviewSchema):
    tasks: SourceStatus
    calendar: SourceStatus
    projects: SourceStatus
    people: SourceStatus


class ConflictEvent(OverviewSchema):
    id: EntityId
    title: str


class CalendarConflictDetails(OverviewSchema):
    events: tuple[ConflictEvent, ConflictEvent]
    assumed_end: bool

    @model_validator(mode="after")
    def check_distinct_events(self) -> Self:
        first, second = self.events
        if first.id == second.id:
            raise ValueError("a conflict must reference two distinct calendar events")
        return self


class AttentionItem(OverviewSchema):
    source: SourceReference
    kind: AttentionKind
    title: str
    description: str
    project_id: EntityId | None = None
    owner_id: EntityId | None = None
    requester_id: EntityId | None = None
    priority: Priority | None = None
    due_date: CalendarDate | None = None
    due_time: LocalTime | None = None
    waiting_since: CalendarDate | None = None
    conflict: CalendarConflictDetails | None = None

    @model_validator(mode="after")
    def check_kind(self) -> Self:
        if self.kind == "calendar":
            task_fields = (
                self.owner_id, self.requester_id, self.priority,
                self.due_date, self.due_time, self.waiting_since,
            )
            if (
                self.source.kind != "calendar-conflict"
                or self.conflict is None
                or any(value is not None for value in task_fields)
            ):
                raise ValueError("calendar warnings require conflict details and no task fields")
            return self

        if self.source.kind != "task" or self.owner_id is None or self.conflict is not None:
            raise ValueError("task attention requires a task source and owner")
        if (self.kind == "overdue" or self.due_time is not None) and self.due_date is None:
            raise ValueError("a timed or overdue task needs a due date")
        if self.kind == "follow-up":
            if self.requester_id in (None, self.owner_id) or self.waiting_since is None:
                raise ValueError("follow-up requires a distinct requester and reference date")
        elif self.waiting_since is not None:
            raise ValueError("waitingSince is only used for follow-up")
        return self


class AttentionCounts(OverviewSchema):
    overdue: Count | None
    follow_up: Count | None
    calendar: Count | None
    capture: Count | None


class AttentionPanel(OverviewSchema):
    items: list[AttentionItem]
    counts_by_kind: AttentionCounts


class TimelineItem(OverviewSchema):
    source: SourceReference
    kind: TimelineKind
    title: str
    description: str
    date: CalendarDate
    time: LocalTime | None = None
    end_time: LocalTime | None = None
    location: str | None = None
    project_id: EntityId | None = None
    attendee_ids: list[EntityId]

    @model_validator(mode="after")
    def check_source_and_time(self) -> Self:
        if self.source.kind == "calendar-conflict":
            raise ValueError("calendar conflicts belong in Attention")
        if self.source.kind == "task" and (
            self.kind == "meeting" or self.attendee_ids or self.end_time is not None
        ):
            raise ValueError("task timeline entries are deadlines or milestones without attendees or end times")
        if self.end_time is not None and (self.time is None or self.end_time <= self.time):
            raise ValueError("a same-day end time must be after the start time")
        if len(set(self.attendee_ids)) != len(self.attendee_ids):
            raise ValueError("attendeeIds must be unique")
        return self


class TimelinePanel(OverviewSchema):
    items: list[TimelineItem]
    next_deadline: TimelineItem | None
    today_count: Count | None


class PriorityCounts(OverviewSchema):
    high: Count
    normal: Count
    low: Count


class AssigneeCount(OverviewSchema):
    owner_id: EntityId
    count: Count


class WorkMetrics(OverviewSchema):
    open_tasks: Count | None
    deadlines_next_7_days: Count | None
    open_by_priority: PriorityCounts | None
    open_by_assignee: list[AssigneeCount] | None

    @model_validator(mode="after")
    def check_breakdowns(self) -> Self:
        if self.open_tasks is None:
            if self.open_by_priority is not None or self.open_by_assignee is not None:
                raise ValueError("missing openTasks requires unavailable breakdowns")
            return self
        if self.open_by_priority is None or self.open_by_assignee is None:
            raise ValueError("openTasks requires both breakdowns")
        owners = {item.owner_id for item in self.open_by_assignee}
        if len(owners) != len(self.open_by_assignee):
            raise ValueError("openByAssignee must contain one entry per owner")
        priority = self.open_by_priority
        if (
            priority.high + priority.normal + priority.low != self.open_tasks
            or sum(item.count for item in self.open_by_assignee) != self.open_tasks
        ):
            raise ValueError("both breakdowns must sum to openTasks")
        return self


class MilestoneSummary(OverviewSchema):
    task_id: EntityId
    title: str
    due_date: CalendarDate | None = None


class ActiveProject(OverviewSchema):
    id: EntityId
    code: str
    name: str
    description: str
    discipline: str
    status: Literal["on-track", "needs-attention"]
    phase: str
    due_date: CalendarDate | None = None
    member_ids: list[EntityId]
    open_tasks: Count | None
    overdue_tasks: Count | None
    next_milestone: MilestoneSummary | None

    @model_validator(mode="after")
    def check_project_counts(self) -> Self:
        if len(set(self.member_ids)) != len(self.member_ids):
            raise ValueError("memberIds must be unique")
        if (self.open_tasks is None) != (self.overdue_tasks is None):
            raise ValueError("project task counts must be available together")
        if (
            self.overdue_tasks is not None
            and self.open_tasks is not None
            and self.overdue_tasks > self.open_tasks
        ):
            raise ValueError("overdueTasks cannot exceed openTasks")
        return self


class ActiveProjectsPanel(OverviewSchema):
    items: list[ActiveProject]
    total: Count | None


def _require_count_availability(field: str, count: int | None, ready: bool) -> None:
    if ready != (count is not None):
        raise ValueError(f"{field} must have a count exactly when its sources are ready")


class OverviewResponse(OverviewSchema):
    workspace_id: EntityId
    as_of: Instant
    timezone: Timezone
    sources: SourceAvailability
    people: list[PersonSummary]
    attention: AttentionPanel
    timeline: TimelinePanel
    metrics: WorkMetrics
    active_projects: ActiveProjectsPanel

    @model_validator(mode="after")
    def check_source_availability(self) -> Self:
        tasks_ready = self.sources.tasks == "ready"
        calendar_ready = self.sources.calendar == "ready"
        timeline_ready = tasks_ready and calendar_ready
        projects_ready = self.sources.projects == "ready"

        counts = self.attention.counts_by_kind
        visible = Counter(item.kind for item in self.attention.items)
        for kind, count, ready in (
            ("overdue", counts.overdue, tasks_ready),
            ("follow-up", counts.follow_up, tasks_ready),
            ("calendar", counts.calendar, calendar_ready),
            ("capture", counts.capture, tasks_ready),
        ):
            _require_count_availability(f"attention count for {kind}", count, ready)
            if visible[kind] > (0 if count is None else count):
                raise ValueError(f"attention count for {kind} cannot be below its visible rows")

        for item in self.timeline.items:
            if not (tasks_ready if item.source.kind == "task" else calendar_ready):
                raise ValueError("timeline rows require their source to be ready")
        _require_count_availability("todayCount", self.timeline.today_count, timeline_ready)
        if self.timeline.next_deadline is not None and (
            not timeline_ready or self.timeline.next_deadline.kind == "meeting"
        ):
            raise ValueError("nextDeadline requires complete Timeline data and a deadline or milestone")

        _require_count_availability("openTasks", self.metrics.open_tasks, tasks_ready)
        _require_count_availability(
            "deadlinesNext7Days", self.metrics.deadlines_next_7_days, timeline_ready
        )
        _require_count_availability(
            "activeProjects.total", self.active_projects.total, projects_ready
        )
        if len(self.active_projects.items) > (self.active_projects.total or 0):
            raise ValueError("project total cannot be below the number of visible projects")
        for project in self.active_projects.items:
            _require_count_availability("project.openTasks", project.open_tasks, tasks_ready)
            if not tasks_ready and project.next_milestone is not None:
                raise ValueError("a next milestone requires Task data")
        if self.sources.people == "unavailable" and self.people:
            raise ValueError("people entries require the Person source to be ready")
        return self

    @model_validator(mode="after")
    def check_unique_references(self) -> Self:
        for name, keys in (
            ("attention", [(item.source.kind, item.source.id) for item in self.attention.items]),
            ("timeline", [(item.source.kind, item.source.id) for item in self.timeline.items]),
            ("people", [person.id for person in self.people]),
            ("activeProjects", [project.id for project in self.active_projects.items]),
        ):
            if len(set(keys)) != len(keys):
                raise ValueError(f"{name} must not contain duplicate references")
        return self

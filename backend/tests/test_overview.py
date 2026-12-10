from datetime import UTC, date, datetime, time
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app
from app.schemas.overview import OverviewResponse
from app.services.overview_readers import (
    CalendarConflictRead,
    CalendarOccurrenceRead,
    CalendarRead,
    OverviewReadScope,
    PersonRead,
    ProjectRead,
    TaskRead,
)


FIXTURES = Path(__file__).parent / "fixtures" / "overview"


def load_response(name: str) -> OverviewResponse:
    return OverviewResponse.model_validate_json((FIXTURES / f"{name}.json").read_bytes())


@pytest.mark.parametrize("name", ["populated", "empty", "partial"])
def test_response_fixture_round_trips_as_camel_case(name: str) -> None:
    raw = (FIXTURES / f"{name}.json").read_text(encoding="utf-8")
    response = load_response(name)
    assert response.model_dump_json(by_alias=True, indent=2) == raw.strip()


def test_populated_response_preserves_references_and_personal_tasks() -> None:
    response = load_response("populated")
    overdue, conflict, follow_up, capture = response.attention.items
    assert overdue.owner_id == "maya"
    assert overdue.requester_id is None
    assert follow_up.requester_id == overdue.owner_id != follow_up.owner_id
    assert capture.requester_id == capture.owner_id
    assert capture.source == response.timeline.next_deadline.source
    assert {event.id for event in conflict.conflict.events} == {"review", "handoff"}
    assert response.active_projects.items[0].next_milestone.task_id == "milestone"


def test_empty_and_unavailable_have_different_counts() -> None:
    empty = load_response("empty")
    partial = load_response("partial")
    assert empty.attention.counts_by_kind.overdue == 0
    assert empty.timeline.today_count == empty.metrics.open_tasks == 0
    assert empty.active_projects.total == 0
    assert empty.people == []
    assert partial.attention.counts_by_kind.overdue is None
    assert partial.attention.counts_by_kind.calendar == 1
    assert partial.timeline.today_count is None
    assert len(partial.timeline.items) == 2
    assert partial.metrics.open_tasks is None
    assert partial.metrics.open_by_assignee is None
    assert partial.active_projects.total == 1
    assert partial.active_projects.items[0].open_tasks is None
    assert partial.active_projects.items[0].overdue_tasks is None


def test_task_data_can_render_without_calendar_and_people() -> None:
    payload = load_response("populated").model_dump(mode="json", by_alias=True)
    payload["sources"].update(calendar="unavailable", people="unavailable")
    payload["people"] = []
    payload["attention"]["items"].pop(1)
    payload["attention"]["countsByKind"]["calendar"] = None
    payload["timeline"]["items"] = payload["timeline"]["items"][2:]
    payload["timeline"].update(nextDeadline=None, todayCount=None)
    payload["metrics"]["deadlinesNext7Days"] = None

    response = OverviewResponse.model_validate(payload)
    assert response.metrics.open_tasks == 5
    assert response.metrics.deadlines_next_7_days is None
    assert response.timeline.items[0].source.id == "report"
    assert response.attention.items[0].owner_id == "maya"


def test_lists_can_be_limited_without_lowering_totals() -> None:
    payload = load_response("populated").model_dump(mode="json", by_alias=True)
    payload["attention"]["items"] = []
    payload["timeline"]["items"] = []
    payload["activeProjects"]["items"] = []

    response = OverviewResponse.model_validate(payload)
    assert response.attention.counts_by_kind.overdue == 1
    assert response.timeline.next_deadline.source.id == "report"
    assert response.timeline.today_count == 2
    assert response.metrics.open_tasks == 5
    assert response.active_projects.total == 1


@pytest.mark.parametrize(
    ("path", "value"),
    [
        (("workspaceId",), ""),
        (("workspaceId",), 42),
        (("workspaceId",), "bad workspace"),
        (("asOf",), "2026-03-28T07:30:00"),
        (("asOf",), "0001-01-01T00:00:00+01:00"),
        (("asOf",), 1_774_682_200),
        (("timezone",), "+01:00"),
        (("timezone",), "Europe/Unknown"),
        (("timezone",), "localtime"),
        (("timezone",), "right/Europe/Berlin"),
        (("attention", "items", 0, "source", "id"), " "),
        (("attention", "items", 0, "dueDate"), "2026-02-29"),
        (("attention", "items", 0, "dueDate"), "2026-03-27T00:00:00Z"),
        (("attention", "items", 0, "dueDate"), None),
        (("attention", "items", 2, "requesterId"), "luis"),
        (("attention", "countsByKind", "followUp"), 0),
        (("attention", "countsByKind", "calendar"), None),
        (("timeline", "items", 0, "time"), "24:00"),
        (("timeline", "items", 0, "time"), "10:00:00"),
        (("timeline", "items", 0, "time"), "10:00+01:00"),
        (("timeline", "items", 0, "endTime"), "10:00"),
        (("timeline", "items", 0, "attendeeIds"), ["maya", "maya"]),
        (("timeline", "items", 2, "attendeeIds"), ["maya"]),
        (("timeline", "nextDeadline", "kind"), "meeting"),
        (("timeline", "todayCount"), -1),
        (("metrics", "openTasks"), True),
        (("metrics", "deadlinesNext7Days"), "2"),
        (("metrics", "openByPriority", "high"), 0),
        (("metrics", "openByAssignee", 1, "ownerId"), "maya"),
        (("activeProjects", "total"), 0),
        (("activeProjects", "items", 0, "status"), "On track"),
        (("activeProjects", "items", 0, "overdueTasks"), 6),
        (("people", 1, "id"), "maya"),
    ],
)
def test_invalid_response_values(path: tuple[str | int, ...], value: object) -> None:
    payload = load_response("populated").model_dump(mode="json", by_alias=True)
    target = payload
    for part in path[:-1]:
        target = target[part]
    target[path[-1]] = value

    with pytest.raises(ValidationError):
        OverviewResponse.model_validate(payload)


def test_unavailable_task_counts_cannot_be_zero() -> None:
    payload = load_response("partial").model_dump(mode="json", by_alias=True)
    payload["metrics"].update(
        openTasks=0, openByPriority={"high": 0, "normal": 0, "low": 0}, openByAssignee=[]
    )
    with pytest.raises(ValidationError, match="openTasks must have a count"):
        OverviewResponse.model_validate(payload)


def test_same_task_cannot_be_returned_twice_in_attention() -> None:
    payload = load_response("populated").model_dump(mode="json", by_alias=True)
    payload["attention"]["items"][0]["source"] = payload["attention"]["items"][3]["source"]

    with pytest.raises(ValidationError, match="duplicate references"):
        OverviewResponse.model_validate(payload)


def test_json_schema_uses_camel_case_and_local_time_format() -> None:
    schema = OverviewResponse.model_json_schema(mode="serialization", by_alias=True)
    assert set(schema["properties"]) == {
        "workspaceId", "asOf", "timezone", "sources", "people", "attention",
        "timeline", "metrics", "activeProjects",
    }
    fields = schema["$defs"]["TimelineItem"]["properties"]
    assert fields["date"]["format"] == "date"
    assert fields["time"]["anyOf"][0]["pattern"].startswith("^")


def test_timestamp_normalizes_and_local_times_survive_dst_boundary() -> None:
    payload = load_response("populated").model_dump(mode="json", by_alias=True)
    payload["asOf"] = "2026-03-29T00:30:00+01:00"
    response = OverviewResponse.model_validate(payload)
    timezone = ZoneInfo(response.timezone)
    assert response.as_of == datetime(2026, 3, 28, 23, 30, tzinfo=UTC)
    assert response.as_of.astimezone(timezone).date() == date(2026, 3, 29)
    assert response.timeline.next_deadline.time == time(16, 30)
    assert response.timeline.items[-1].time is None
    json_response = response.model_dump(mode="json", by_alias=True)
    assert json_response["asOf"] == "2026-03-28T23:30:00Z"
    assert json_response["timeline"]["nextDeadline"]["time"] == "16:30"


def test_reader_scope_covers_each_kind_of_workspace_record() -> None:
    response = load_response("populated")
    scope = OverviewReadScope(
        workspace_id=response.workspace_id,
        viewer_person_id="maya",
        as_of=response.as_of,
        timezone=response.timezone,
    )
    calendar = CalendarRead(
        occurrences=[
            CalendarOccurrenceRead(
                workspace_id=scope.workspace_id, id="review", kind="meeting",
                title="Results review", description="", date=date(2026, 3, 28),
                time=time(10), end_time=time(10, 45), attendee_ids=["maya", "luis"],
            )
        ],
        conflicts=[
            CalendarConflictRead(
                workspace_id=scope.workspace_id, id="review-and-handoff",
                details=response.attention.items[1].conflict,
            )
        ],
    )
    project = response.active_projects.items[0]
    records = [
        TaskRead(
            workspace_id=scope.workspace_id, id="report", title="Submit analysis report",
            description="", owner_id="maya", requester_id="maya", status="in-progress",
            source="capture", created_date=date(2026, 3, 27), milestone=False,
        ),
        *calendar.occurrences,
        *calendar.conflicts,
        ProjectRead(
            workspace_id=scope.workspace_id,
            **project.model_dump(exclude={"open_tasks", "overdue_tasks", "next_milestone"}),
        ),
        PersonRead(workspace_id=scope.workspace_id, **response.people[0].model_dump()),
    ]
    scope.check_records(records)
    for record in records:
        foreign_record = record.model_copy(update={"workspace_id": "workspace-b"})
        with pytest.raises(ValueError, match="another workspace"):
            scope.check_records([foreign_record])


def test_task_reader_rejects_due_time_without_date() -> None:
    with pytest.raises(ValidationError, match="timed task needs a due date"):
        TaskRead(
            workspace_id="demo-imaging", id="report", title="Submit analysis report",
            description="", owner_id="maya", status="open", source="manual",
            created_date=date(2026, 3, 27), due_time=time(16, 30), milestone=False,
        )


def test_overview_route_requires_authentication() -> None:
    with TestClient(app) as client:
        path = "/api/workspaces/00000000-0000-0000-0000-000000000001/overview"
        assert client.get(path).status_code == 401
        assert "/api/workspaces/{workspace_id}/overview" in client.get("/openapi.json").json()["paths"]

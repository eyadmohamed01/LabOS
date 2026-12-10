from datetime import date, time as wall_time
from uuid import uuid4

from sqlalchemy import Boolean, Date, ForeignKey, ForeignKeyConstraint, Integer, String, Text, Time, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

SCHEMA = "labos"


def new_id() -> str:
    return str(uuid4())


def workspace_reference(column: str, table: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["workspace_id", column],
        [f"{SCHEMA}.{table}.workspace_id", f"{SCHEMA}.{table}.id"],
    )


class Workspace(Base):
    __tablename__ = "workspaces"
    __table_args__ = {"schema": SCHEMA}

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(160))
    timezone: Mapped[str] = mapped_column(String(80), default="Europe/Berlin")


class WorkspaceRecord:
    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=new_id)
    workspace_id: Mapped[str] = mapped_column(
        Uuid(as_uuid=False), ForeignKey(f"{SCHEMA}.workspaces.id"), index=True
    )


class Person(WorkspaceRecord, Base):
    __tablename__ = "people"
    __table_args__ = {"schema": SCHEMA}

    name: Mapped[str] = mapped_column(String(160))
    initials: Mapped[str] = mapped_column(String(12))


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (workspace_reference("person_id", "people"), {"schema": SCHEMA})

    workspace_id: Mapped[str] = mapped_column(
        Uuid(as_uuid=False), ForeignKey(f"{SCHEMA}.workspaces.id"), primary_key=True
    )
    auth_user_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    role: Mapped[str] = mapped_column(String(12), default="viewer")
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Project(WorkspaceRecord, Base):
    __tablename__ = "projects"
    __table_args__ = {"schema": SCHEMA}

    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text, default="")
    discipline: Mapped[str] = mapped_column(String(160), default="")
    status: Mapped[str] = mapped_column(String(20), default="on-track")
    phase: Mapped[str] = mapped_column(String(80), default="")
    due_date: Mapped[date | None] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class ProjectMember(Base):
    __tablename__ = "project_members"
    __table_args__ = (
        workspace_reference("project_id", "projects"),
        workspace_reference("person_id", "people"),
        {"schema": SCHEMA},
    )

    workspace_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    project_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)


class CalendarEvent(WorkspaceRecord, Base):
    __tablename__ = "calendar_events"
    __table_args__ = (workspace_reference("project_id", "projects"), {"schema": SCHEMA})

    kind: Mapped[str] = mapped_column(String(12))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    date: Mapped[date] = mapped_column(Date)
    time: Mapped[wall_time | None] = mapped_column(Time)
    end_time: Mapped[wall_time | None] = mapped_column(Time)
    location: Mapped[str | None] = mapped_column(String(200))
    project_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False))


class EventAttendee(Base):
    __tablename__ = "event_attendees"
    __table_args__ = (
        workspace_reference("event_id", "calendar_events"),
        workspace_reference("person_id", "people"),
        {"schema": SCHEMA},
    )

    workspace_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    event_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    person_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)


class Task(WorkspaceRecord, Base):
    __tablename__ = "tasks"
    __table_args__ = (
        workspace_reference("owner_id", "people"),
        workspace_reference("requester_id", "people"),
        workspace_reference("created_by_id", "people"),
        workspace_reference("related_person_id", "people"),
        workspace_reference("project_id", "projects"),
        workspace_reference("event_id", "calendar_events"),
        workspace_reference("blocks_id", "tasks"),
        {"schema": SCHEMA},
    )

    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    owner_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    requester_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False))
    created_by_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    related_person_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False))
    project_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False))
    event_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False))
    blocks_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False))
    course_id: Mapped[str | None] = mapped_column(String(120))
    due_date: Mapped[date | None] = mapped_column(Date)
    due_time: Mapped[wall_time | None] = mapped_column(Time)
    created_date: Mapped[date] = mapped_column(Date)
    last_contact_date: Mapped[date | None] = mapped_column(Date)
    follow_up_after_days: Mapped[int | None] = mapped_column(Integer)
    offset_amount: Mapped[int | None] = mapped_column(Integer)
    offset_unit: Mapped[str | None] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), default="open")
    source: Mapped[str] = mapped_column(String(16), default="manual")
    priority: Mapped[str | None] = mapped_column(String(8))
    milestone: Mapped[bool] = mapped_column(Boolean, default=False)
    request_id: Mapped[str | None] = mapped_column(Uuid(as_uuid=False))
    request_fingerprint: Mapped[str | None] = mapped_column(String(64))

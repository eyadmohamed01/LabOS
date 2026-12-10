"""Provision disposable Auth accounts and idempotent demo rows in the local sprint project."""

import json
import os
from datetime import datetime, time, timedelta
from pathlib import Path
from secrets import token_urlsafe
from urllib.parse import urlsplit
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.core.database import create_db_engine, create_session_factory
from app.models.workspace import CalendarEvent, EventAttendee, Membership, Person, Project, ProjectMember, Task, Workspace

AUTH_PORT = 55721
DB_PORT = 55722
APP_URL = "http://127.0.0.1:18518"
LOCAL_HOSTS = {"127.0.0.1", "localhost"}


def demo_id(key: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"labos-sprint20-demo/{key}"))


def assure_local() -> None:
    auth = urlsplit(settings.supabase_url)
    db = make_url(settings.database_url)
    if auth.hostname not in LOCAL_HOSTS or auth.port != AUTH_PORT or db.host not in LOCAL_HOSTS or db.port != DB_PORT:
        raise SystemExit("Expected the dedicated Supabase Local demo ports")


def credentials(path: Path) -> list[dict[str, str]]:
    if path.exists():
        return json.loads(path.read_text())
    rows = [
        {"email": f"labos-demo-{name}-{token_urlsafe(4).lower()}@example.com", "password": token_urlsafe(24) + "Aa1!"}
        for name in ("imaging", "archive")
    ]
    os.umask(0o077)
    path.write_text(json.dumps(rows, indent=2) + "\n")
    return rows


def provision(api: httpx.Client, login: dict[str, str]) -> str:
    response = api.post("/api/auth/login", json=login)
    if response.status_code == 200:
        return response.json()["user"]["id"]
    response = api.post("/api/auth/register", json=login)
    if response.status_code != 200 or response.json()["session"] is None:
        raise SystemExit(f"Demo registration did not return a session (HTTP {response.status_code})")
    return response.json()["user"]["id"]


def seed_accounts(path: Path) -> None:
    assure_local()
    accounts = credentials(path)
    with httpx.Client(base_url=APP_URL, timeout=15, trust_env=False) as api:
        auth_ids = [provision(api, login) for login in accounts]
    today = datetime.now(ZoneInfo("Europe/Berlin")).date()
    engine = create_db_engine()
    factory = create_session_factory(engine)
    with factory.begin() as db:
        for index, key in enumerate(("imaging", "archive")):
            workspace_id = demo_id(f"{key}/workspace")
            person_id = demo_id(f"{key}/person")
            if db.get(Workspace, workspace_id):
                member = db.get(Membership, (workspace_id, auth_ids[index]))
                if member is None:
                    raise SystemExit("The seeded workspace belongs to a different local account")
                continue
            workspace_name = "Imaging Lab" if index == 0 else "Archive Lab"
            display_name = "Demo Researcher" if index == 0 else "Demo Archivist"
            db.add(Workspace(id=workspace_id, name=workspace_name, timezone="Europe/Berlin"))
            db.flush()
            db.add(Person(id=person_id, workspace_id=workspace_id, name=display_name, initials="DR" if index == 0 else "DA"))
            db.flush()
            db.add(Membership(
                workspace_id=workspace_id, auth_user_id=auth_ids[index], person_id=person_id, role="owner",
            ))
            project_id = demo_id(f"{key}/project")
            db.add(Project(
                id=project_id, workspace_id=workspace_id, code="IMG" if index == 0 else "ARC",
                name="Microscopy Pilot" if index == 0 else "Archive Inventory",
                description="Synthetic project for the local demo.", discipline="Research",
                phase="Review", due_date=today + timedelta(days=14),
            ))
            db.flush()
            db.add(ProjectMember(workspace_id=workspace_id, project_id=project_id, person_id=person_id))
            event_id = demo_id(f"{key}/event")
            db.add(CalendarEvent(
                id=event_id, workspace_id=workspace_id, title="Weekly research review",
                kind="meeting", date=today + timedelta(days=1), time=time(10), end_time=time(10, 30),
                project_id=project_id,
            ))
            db.flush()
            db.add(EventAttendee(workspace_id=workspace_id, event_id=event_id, person_id=person_id))
            for suffix, title, days, milestone in (
                ("review", "Review the pilot notes" if index == 0 else "Check archive inventory", -1, False),
                ("milestone", "Publish the checked dataset", 4, True),
            ):
                db.add(Task(
                    id=demo_id(f"{key}/{suffix}"), workspace_id=workspace_id, title=title,
                    owner_id=person_id, created_by_id=person_id, project_id=project_id,
                    created_date=today, due_date=today + timedelta(days=days),
                    priority="high" if days < 0 else "normal", milestone=milestone,
                ))
    print("Seeded two isolated demo workspaces. Credentials are in the private demo state directory.")


if __name__ == "__main__":
    seed_accounts(Path(os.environ["LABOS_DEMO_CREDENTIAL_FILE"]))

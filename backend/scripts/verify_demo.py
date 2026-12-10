"""Exercise the API against a running, isolated Supabase Local demo."""

import json
import os
from datetime import date, timedelta
from pathlib import Path
from uuid import uuid4

import httpx

from seed_demo import APP_URL, assure_local


def expect(response: httpx.Response, code: int) -> httpx.Response:
    if response.status_code != code:
        raise AssertionError(f"{response.request.method} {response.request.url.path}: "
                             f"expected HTTP {code}, got {response.status_code}")
    return response


def verify() -> None:
    assure_local()
    accounts = json.loads(Path(os.environ["LABOS_DEMO_CREDENTIAL_FILE"]).read_text())
    with httpx.Client(base_url=APP_URL, timeout=15, trust_env=False) as api:
        sessions = [expect(api.post("/api/auth/login", json=account), 200).json() for account in accounts]
        headers = [{"Authorization": "Bearer " + session["access_token"]} for session in sessions]
        workspaces = [expect(api.get("/api/workspaces", headers=header), 200).json() for header in headers]
        assert all(len(choices) == 1 for choices in workspaces)
        first, second = (items[0] for items in workspaces)
        assert first["id"] != second["id"]
        root = "/api/workspaces/" + second["id"]
        for path in ("/overview", "/tasks", "/events", "/people"):
            expect(api.get(root + path, headers=headers[0]), 404)
        invalid = "short"
        denied = expect(api.post("/api/auth/register", json={"email": "check@example.com", "password": invalid}), 422)
        assert invalid not in denied.text and '"input"' not in denied.text
        print("PASS real login, membership isolation, and credential redaction")

        header = headers[1]
        expect(api.get("/api/auth/session", headers=header), 200)
        before = expect(api.get(root + "/overview", headers=header), 200).json()
        clock = date.fromisoformat(before["asOf"][:10])
        day = (clock + timedelta(days=2)).isoformat()
        marker = uuid4().hex[:8]
        payload = {
            "title": f"API verification {marker}", "source": "capture",
            "requestId": str(uuid4()), "dueDate": day, "priority": "high",
        }
        created = expect(api.post(root + "/tasks", headers=header, json=payload), 201).json()
        repeated = expect(api.post(root + "/tasks", headers=header, json=payload), 201).json()
        assert created["id"] == repeated["id"] and created["ownerId"] == second["personId"]
        task_path = root + "/tasks/" + created["id"]
        after = expect(api.get(root + "/overview", headers=header), 200).json()
        assert after["metrics"]["openTasks"] == before["metrics"]["openTasks"] + 1
        assert any(row["source"]["id"] == created["id"] for row in after["attention"]["items"])
        assert any(row["source"]["id"] == created["id"] for row in after["timeline"]["items"])
        expect(api.post(root + "/tasks", headers=header, json={
            "title": "Foreign owner", "ownerId": first["personId"],
        }), 422)
        expect(api.patch(root.replace(second["id"], first["id"]) + "/tasks/" + created["id"] + "/status",
                         headers=headers[0], json={"status": "completed"}), 404)
        expect(api.patch(task_path + "/status", headers=header, json={"status": "completed"}), 200)
        completed = expect(api.get(root + "/overview", headers=header), 200).json()
        assert completed["metrics"]["openTasks"] == before["metrics"]["openTasks"]
        expect(api.patch(task_path + "/status", headers=header, json={"status": "open"}), 200)
        print("PASS canonical Task, idempotency, due-date Timeline, complete/reopen, authenticated counts")

        event = expect(api.post(root + "/events", headers=header, json={
            "title": f"Calendar verification {marker}", "date": day, "time": "10:00",
            "endTime": "10:30", "attendeeIds": [second["personId"]],
        }), 201).json()
        fields = {
            "title": created["title"], "eventId": event["id"],
            "offset": {"amount": 1, "unit": "calendar-days"},
        }
        linked = expect(api.put(task_path, headers=header, json=fields), 200).json()
        assert linked["dueDate"] == (date.fromisoformat(day) + timedelta(days=1)).isoformat()
        event["date"] = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
        event_id = event.pop("id")
        event_path = root + "/events/" + event_id
        expect(api.put(event_path, headers=header, json=event), 200)
        stored_tasks = expect(api.get(root + "/tasks", headers=header), 200).json()
        assert next(row for row in stored_tasks if row["id"] == created["id"])["dueDate"] == (
            date.fromisoformat(day) + timedelta(days=2)
        ).isoformat()
        timeline = expect(api.get(root + "/overview", headers=header), 200).json()["timeline"]["items"]
        assert any(row["source"]["id"] == event_id for row in timeline)
        expect(api.delete(event_path, headers=header), 204)
        kept = expect(api.get(root + "/tasks", headers=header), 200).json()
        assert next(row for row in kept if row["id"] == created["id"])["eventId"] is None
        print("PASS Calendar create, update, attendee read, Timeline and linked deadlines")

        rotated = expect(api.post("/api/auth/refresh", json={
            "refresh_token": sessions[1]["refresh_token"],
        }), 200).json()
        rotated_header = {"Authorization": "Bearer " + rotated["access_token"]}
        expect(api.get("/api/auth/session", headers=rotated_header), 200)
        expect(api.post("/api/auth/logout", headers=rotated_header), 204)
        denied_refresh = api.post("/api/auth/refresh", json={"refresh_token": rotated["refresh_token"]})
        assert denied_refresh.status_code in {400, 401, 403}
        expect(api.get(root + "/overview"), 401)
        print("PASS real token rotation, logout revocation and anonymous denial")


if __name__ == "__main__":
    verify()

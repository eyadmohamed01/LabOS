import pytest

from app.core.config import settings
from app.services import http, mailer
from app.services.token_store import MemoryTokenStore, set_token_store


@pytest.fixture(autouse=True)
def isolated_calendar_state(monkeypatch):
    """Every test gets an empty token store, no real network, no real SMTP and fixed settings."""
    set_token_store(MemoryTokenStore())
    http.set_transport_factory(None)
    mailer.set_smtp_factory(None)
    for name, value in {
        "app_env": "development",
        "demo_user_id": "elena",
        "google_client_id": "",
        "google_client_secret": "",
        "microsoft_client_id": "",
        "microsoft_client_secret": "",
        "smtp_host": "",
        "smtp_from": "",
        "token_encryption_key": "",
        "database_url": "",
        "supabase_url": "",
        "public_api_url": "http://api.test",
        "frontend_url": "http://app.test",
    }.items():
        monkeypatch.setattr(settings, name, value)
    yield
    set_token_store(None)
    http.set_transport_factory(None)
    mailer.set_smtp_factory(None)

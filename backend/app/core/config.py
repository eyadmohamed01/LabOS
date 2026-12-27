from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    backend_cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    database_url: str = ""
    supabase_url: str = ""
    supabase_publishable_key: str = ""

    # Calendar sync (Google / Outlook). Leave empty to keep the feature switched off:
    # /api/calendar-sync/providers then reports each provider as "not configured".
    public_api_url: str = "http://localhost:8000"  # Origin the provider redirects back to (OAuth callback).
    frontend_url: str = "http://localhost:3000"  # Where the callback sends the browser afterwards.
    google_client_id: str = ""
    google_client_secret: str = ""
    microsoft_client_id: str = ""
    microsoft_client_secret: str = ""
    microsoft_tenant: str = "common"  # "common" = work/school and personal accounts.
    # Secret used to sign the OAuth `state` value and (optionally) encrypt stored tokens.
    oauth_state_secret: str = ""
    token_encryption_key: str = ""  # Fernet key. Empty = tokens stored unencrypted (development only).
    # Outgoing mail for .ics invites (works for every calendar, including iCloud).
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    # The backend has no sign-in yet. Until it has, requests are attributed to this user in development.
    demo_user_id: str = "elena"

    @property
    def cors_origins(self) -> list[str]:
        return [item.strip() for item in self.backend_cors_origins.split(",") if item.strip()]


settings = Settings()

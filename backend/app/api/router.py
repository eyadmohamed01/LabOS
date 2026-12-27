from fastapi import APIRouter

from app.api.calendar_sync import router as calendar_sync_router
from app.api.auth import router as auth_router
from app.api.health import router as health_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(calendar_sync_router)
api_router.include_router(auth_router)

from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthenticatedUser, get_current_user
from app.core.database import get_db
from app.models.workspace import Membership, Workspace
from app.schemas.workspace import WorkspaceView

Actor = Annotated[AuthenticatedUser, Depends(get_current_user)]
Database = Annotated[Session, Depends(get_db)]


@dataclass(frozen=True)
class WorkspaceAccess:
    workspace: Workspace
    member: Membership

    @property
    def id(self) -> str:
        return self.workspace.id

    @property
    def person_id(self) -> str:
        return self.member.person_id

    def require_write(self) -> None:
        if self.member.role not in ("owner", "editor"):
            raise HTTPException(403, "Editing this workspace is not allowed")

    def view(self) -> WorkspaceView:
        return WorkspaceView(
            id=self.id,
            name=self.workspace.name,
            timezone=self.workspace.timezone,
            person_id=self.person_id,
            role=self.member.role,
        )


def actor_memberships(db: Session, actor: AuthenticatedUser):
    try:
        account = str(UUID(actor.id))
    except ValueError:
        raise HTTPException(401, "Invalid account identity") from None
    return (
        select(Workspace, Membership)
        .join(Membership, Workspace.id == Membership.workspace_id)
        .where(Membership.auth_user_id == account, Membership.active.is_(True))
    )


def get_workspace_access(workspace_id: UUID, actor: Actor, db: Database) -> WorkspaceAccess:
    result = db.execute(actor_memberships(db, actor).where(Workspace.id == str(workspace_id))).one_or_none()
    if result is None:
        raise HTTPException(404, "Workspace not found")
    return WorkspaceAccess(*result)


Access = Annotated[WorkspaceAccess, Depends(get_workspace_access)]

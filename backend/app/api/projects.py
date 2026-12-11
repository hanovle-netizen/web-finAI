from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.api.deps import get_current_user
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import Ledger, Project, User
from app.schemas.schemas import ProjectCreate, ProjectRead, ProjectUpdate

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectRead])
def list_projects(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return session.exec(
        select(Project).where(
            Project.user_id == user.id,
            Project.ledger_id == ledger_id,
            Project.is_active == True,  # noqa: E712
        )
    ).all()


@router.post("", response_model=ProjectRead)
def create_project(
    data: ProjectCreate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    ledger = session.get(Ledger, data.ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)
    project = Project(user_id=user.id, ledger_id=data.ledger_id, name=data.name)
    session.add(project)
    session.commit()
    session.refresh(project)
    return project


@router.put("/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int,
    data: ProjectUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    project = session.get(Project, project_id)
    if project is None or project.user_id != user.id:
        raise AppError(ErrorCode.PROJECT_NOT_FOUND)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(project, key, value)
    session.add(project)
    session.commit()
    session.refresh(project)
    return project


@router.delete("/{project_id}")
def delete_project(
    project_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    project = session.get(Project, project_id)
    if project is None or project.user_id != user.id:
        raise AppError(ErrorCode.PROJECT_NOT_FOUND)
    project.is_active = False
    session.add(project)
    session.commit()
    return {"ok": True}

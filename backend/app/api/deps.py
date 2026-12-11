from fastapi import Depends
from fastapi.security import OAuth2PasswordBearer
from sqlmodel import Session, select

from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.core.security import decode_token
from app.models.models import Ledger, Project, User

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="auth/login")


def get_current_user(
    token: str = Depends(oauth2_scheme),
    session: Session = Depends(get_session),
) -> User:
    credentials_exception = AppError(ErrorCode.AUTH_TOKEN_INVALID)
    username = decode_token(token)
    if username is None:
        raise credentials_exception
    user = session.exec(select(User).where(User.username == username)).first()
    if user is None:
        raise credentials_exception
    return user


def require_ledger(session: Session, user: User, ledger_id: int) -> Ledger:
    ledger = session.get(Ledger, ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)
    return ledger


def require_project(session: Session, user: User, ledger_id: int, project_id: int | None) -> None:
    """Проект должен быть своим и из того же раздела, что и запись."""
    if project_id is None:
        return
    project = session.get(Project, project_id)
    if project is None or project.user_id != user.id or project.ledger_id != ledger_id:
        raise AppError(ErrorCode.PROJECT_NOT_FOUND)

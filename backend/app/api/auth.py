from fastapi import APIRouter, Depends, Request
from fastapi.security import OAuth2PasswordRequestForm
from sqlmodel import Session, select

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.db import get_session
from app.core.rate_limit import check_login_allowed, record_login_failure, reset_login_failures
from app.core.errors import AppError, ErrorCode
from app.core.security import create_access_token, hash_password, verify_password
from app.models.models import Ledger, User
from app.schemas.schemas import ChangePasswordRequest, RegisterRequest, TokenResponse
from app.services.defaults import seed_default_categories

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse)
def register(data: RegisterRequest, session: Session = Depends(get_session)):
    existing = session.exec(select(User)).first()
    if existing is not None:
        raise AppError(ErrorCode.AUTH_REGISTRATION_CLOSED)
    user = User(username=data.username, hashed_password=hash_password(data.password))
    session.add(user)
    session.commit()
    session.refresh(user)
    seed_default_categories(session, user.id)
    session.add(Ledger(user_id=user.id, name="Личное", kind="personal", is_default=True))
    session.commit()
    token = create_access_token(subject=user.username)
    return TokenResponse(access_token=token)


@router.post("/change-password")
def change_password(
    data: ChangePasswordRequest,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    if settings.demo_mode:
        raise AppError(ErrorCode.AUTH_DEMO_READONLY)
    if not verify_password(data.current_password, user.hashed_password):
        raise AppError(ErrorCode.AUTH_WRONG_PASSWORD)
    user.hashed_password = hash_password(data.new_password)
    session.add(user)
    session.commit()
    return {"ok": True}


@router.post("/login", response_model=TokenResponse)
def login(
    request: Request,
    form_data: OAuth2PasswordRequestForm = Depends(),
    session: Session = Depends(get_session),
):
    client = request.client.host if request.client else "unknown"
    check_login_allowed(client)
    user = session.exec(select(User).where(User.username == form_data.username)).first()
    if user is None or not verify_password(form_data.password, user.hashed_password):
        record_login_failure(client)
        raise AppError(ErrorCode.AUTH_INVALID_CREDENTIALS)
    reset_login_failures(client)
    token = create_access_token(subject=user.username)
    return TokenResponse(access_token=token)

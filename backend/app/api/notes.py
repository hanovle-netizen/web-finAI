from datetime import date

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.api.deps import get_current_user, require_ledger
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import Note, User
from app.schemas.schemas import NoteCreate, NoteRead, NoteUpdate

router = APIRouter(prefix="/notes", tags=["notes"])


@router.get("", response_model=list[NoteRead])
def list_notes(
    ledger_id: int,
    date_from: date | None = None,
    date_to: date | None = None,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    query = select(Note).where(Note.user_id == user.id, Note.ledger_id == ledger_id)
    if date_from:
        query = query.where(Note.date >= date_from)
    if date_to:
        query = query.where(Note.date <= date_to)
    return session.exec(query.order_by(Note.date.desc())).all()


@router.post("", response_model=NoteRead)
def create_note(
    data: NoteCreate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    require_ledger(session, user, data.ledger_id)
    note = Note(
        user_id=user.id,
        ledger_id=data.ledger_id,
        text=data.text,
        title=data.title,
        date=data.date,
        time=data.time,
        is_task=data.is_task,
        status=data.status,
        priority=data.priority,
    )
    session.add(note)
    session.commit()
    session.refresh(note)
    return note


@router.put("/{note_id}", response_model=NoteRead)
def update_note(
    note_id: int,
    data: NoteUpdate,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    note = session.get(Note, note_id)
    if note is None or note.user_id != user.id:
        raise AppError(ErrorCode.NOTE_NOT_FOUND)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(note, key, value)
    session.add(note)
    session.commit()
    session.refresh(note)
    return note


@router.delete("/{note_id}")
def delete_note(
    note_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    note = session.get(Note, note_id)
    if note is None or note.user_id != user.id:
        raise AppError(ErrorCode.NOTE_NOT_FOUND)
    session.delete(note)
    session.commit()
    return {"ok": True}

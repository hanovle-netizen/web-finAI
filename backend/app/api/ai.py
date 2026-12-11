import json

from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse
from sqlmodel import Session, select

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.db import get_session
from app.core.errors import AppError, ErrorCode
from app.models.models import AgentRun, AgentToolCall, ChatMessage, Ledger, LedgerMemory, User
from app.schemas.schemas import (
    AiRunRead,
    AiToolCallRead,
    AiUsage,
    ChatAction,
    ChatHistoryItem,
    ChatRequest,
    ChatResponse,
)
from app.services import agent_actions
from app.services.agent_log import forget_tool_calls, runs_today, spent_rub
from app.services.ai_agent import run_agent_chat
from app.services.chat_images import delete_chat_images, resolve_chat_image

router = APIRouter(prefix="/ai", tags=["ai"])


@router.post("/chat", response_model=ChatResponse)
def chat(
    data: ChatRequest,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    ledger = session.get(Ledger, data.ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)
    return run_agent_chat(session, user, data.ledger_id, data.message, images=data.images)


@router.delete("/history")
def clear_history(
    ledger_id: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Wipe the conversation itself. Clearing LedgerMemory only drops the model-written
    summary — the raw messages are what the model actually reads back, so 'forget this'
    has to be able to remove them too."""
    ledger = session.get(Ledger, ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)
    messages = session.exec(
        select(ChatMessage).where(ChatMessage.user_id == user.id, ChatMessage.ledger_id == ledger_id)
    ).all()
    for message in messages:
        delete_chat_images(message.image_paths)
        session.delete(message)
    forget_tool_calls(session, ledger_id)
    memory = session.exec(select(LedgerMemory).where(LedgerMemory.ledger_id == ledger_id)).first()
    if memory:
        # The summary counter points at message numbers that no longer exist.
        memory.message_count_at_last_summary = 0
        session.add(memory)
    session.commit()
    return {"ok": True, "deleted": len(messages)}


def _history_item(message: ChatMessage) -> ChatHistoryItem:
    images = json.loads(message.image_paths) if message.image_paths else []
    return ChatHistoryItem(
        id=message.id,
        role=message.role,
        content=message.content,
        created_at=message.created_at,
        actions=agent_actions.load_actions(message),
        images=[f"/ai/chat-images/{p}" for p in images],
    )


def _message_with_action(session: Session, user: User, message_id: int, index: int) -> ChatMessage:
    message = session.get(ChatMessage, message_id)
    if message is None or message.user_id != user.id:
        raise AppError(ErrorCode.CHAT_MESSAGE_NOT_FOUND)
    if index < 0 or index >= len(agent_actions.load_actions(message)):
        raise AppError(ErrorCode.CHAT_ACTION_NOT_FOUND)
    return message


@router.post("/history/{message_id}/actions/{action_index}/confirm", response_model=ChatHistoryItem)
def confirm_action(
    message_id: int,
    action_index: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """The user's yes for a proposed change — the only way such a change is ever carried out."""
    message = _message_with_action(session, user, message_id, action_index)
    try:
        agent_actions.confirm(session, user, message, action_index)
    except agent_actions.ActionError as e:
        raise AppError(ErrorCode.CHAT_ACTION_CONFLICT, str(e))
    return _history_item(message)


@router.post("/history/{message_id}/actions/{action_index}/cancel", response_model=ChatHistoryItem)
def cancel_action(
    message_id: int,
    action_index: int,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Rejects a pending proposal, or marks a finished action as cancelled. For the latter the
    client does the actual undo itself before calling this — this only records it."""
    message = _message_with_action(session, user, message_id, action_index)
    try:
        agent_actions.reject(session, message, action_index)
    except agent_actions.ActionError as e:
        raise AppError(ErrorCode.CHAT_ACTION_CONFLICT, str(e))
    return _history_item(message)


@router.get("/history", response_model=list[ChatHistoryItem])
def history(
    ledger_id: int,
    limit: int = Query(50, ge=1, le=200),
    before_id: int | None = None,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Newest `limit` messages by default; pass `before_id` (the oldest id already shown)
    to page further back — the chat screen otherwise has no way to reach anything before
    the initial window."""
    query = select(ChatMessage).where(ChatMessage.user_id == user.id, ChatMessage.ledger_id == ledger_id)
    if before_id is not None:
        query = query.where(ChatMessage.id < before_id)
    messages = session.exec(query.order_by(ChatMessage.id.desc()).limit(limit)).all()
    result = []
    for m in reversed(messages):
        actions = [ChatAction(**a) for a in json.loads(m.actions_json)] if m.actions_json else []
        images = json.loads(m.image_paths) if m.image_paths else []
        result.append(
            ChatHistoryItem(
                id=m.id,
                role=m.role,
                content=m.content,
                created_at=m.created_at,
                actions=actions,
                images=[f"/ai/chat-images/{p}" for p in images],
            )
        )
    return result


@router.get("/chat-images/{ledger_id}/{filename}")
def get_chat_image(
    ledger_id: int,
    filename: str,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Serves a receipt photo saved by a past chat turn. Auth-gated like everything else
    here — these are a user's real receipts, not something to leave world-readable."""
    ledger = session.get(Ledger, ledger_id)
    if ledger is None or ledger.user_id != user.id:
        raise AppError(ErrorCode.LEDGER_NOT_FOUND)
    path = resolve_chat_image(f"{ledger_id}/{filename}", ledger_id)
    if path is None:
        raise AppError(ErrorCode.CHAT_IMAGE_NOT_FOUND)
    return FileResponse(path)


@router.get("/usage", response_model=AiUsage)
def usage(
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    return AiUsage(
        today_rub=round(spent_rub(session, user.id, today_only=True), 4),
        total_rub=round(spent_rub(session, user.id), 4),
        daily_limit_rub=settings.ai_daily_limit_rub,
        runs_today=runs_today(session, user.id),
    )


@router.get("/runs", response_model=list[AiRunRead])
def runs(
    limit: int = Query(20, ge=1, le=100),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Newest runs with their tool calls — for finding out why the assistant did something."""
    found = session.exec(
        select(AgentRun).where(AgentRun.user_id == user.id).order_by(AgentRun.id.desc()).limit(limit)
    ).all()
    calls: dict[int, list[AiToolCallRead]] = {}
    for c in session.exec(
        select(AgentToolCall).where(AgentToolCall.run_id.in_([r.id for r in found])).order_by(AgentToolCall.id)
    ).all():
        calls.setdefault(c.run_id, []).append(AiToolCallRead.model_validate(c, from_attributes=True))
    return [AiRunRead(**r.model_dump(exclude={"user_id"}), tool_calls=calls.get(r.id, [])) for r in found]

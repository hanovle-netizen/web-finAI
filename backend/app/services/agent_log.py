"""Run journal and spending control for the AI assistant."""
import json
import logging
import time
from datetime import datetime, timezone

from sqlalchemy import delete, func
from sqlmodel import Session, select

from app.core.config import settings
from app.models.models import AgentRun, AgentToolCall

logger = logging.getLogger(__name__)

_MAX_JSON = 2000


def _dump(value) -> str:
    text = json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= _MAX_JSON else text[:_MAX_JSON] + "…"


class RunLog:
    """Collects one run in memory and writes it once, in its own session, so journaling can
    never commit or roll back anything belonging to the chat turn itself."""

    def __init__(self, user_id: int, ledger_id: int, kind: str = "chat"):
        self.run = AgentRun(user_id=user_id, ledger_id=ledger_id, kind=kind, model=settings.kimi_model)
        self.calls: list[AgentToolCall] = []
        self._started = time.monotonic()

    def add_response(self, response) -> None:
        self.run.llm_calls += 1
        usage = getattr(response, "usage", None)
        if usage is None:
            return
        input_tokens = usage.prompt_tokens or 0
        output_tokens = usage.completion_tokens or 0
        details = getattr(usage, "prompt_tokens_details", None)
        cached = min(getattr(details, "cached_tokens", None) or 0, input_tokens)
        self.run.input_tokens += input_tokens
        self.run.cached_tokens += cached
        self.run.output_tokens += output_tokens
        self.run.cost_rub += (
            (input_tokens - cached) * settings.ai_price_input_rub
            + cached * settings.ai_price_cached_rub
            + output_tokens * settings.ai_price_output_rub
        ) / 1_000_000

    def add_tool_call(self, name: str, args: dict, result: dict) -> None:
        self.calls.append(
            AgentToolCall(
                run_id=0,
                ledger_id=self.run.ledger_id,
                name=name,
                args_json=_dump({k: v for k, v in args.items() if not k.startswith("_")}),
                result_json=_dump(result),
                ok="error" not in result,
            )
        )

    def save(self, session: Session, status: str, error: str | None = None) -> None:
        self.run.status = status
        self.run.error = error[:_MAX_JSON] if error else None
        self.run.duration_ms = int((time.monotonic() - self._started) * 1000)
        try:
            with Session(session.get_bind(), expire_on_commit=False) as own:
                own.add(self.run)
                own.flush()
                for call in self.calls:
                    call.run_id = self.run.id
                    own.add(call)
                own.commit()
        except Exception:  # noqa: BLE001 — a broken journal must not break the chat
            logger.exception("could not save the agent run")


def _day_start_utc() -> datetime:
    midnight = datetime.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight.astimezone(timezone.utc).replace(tzinfo=None)


def spent_rub(session: Session, user_id: int, today_only: bool = False) -> float:
    query = select(func.coalesce(func.sum(AgentRun.cost_rub), 0)).where(AgentRun.user_id == user_id)
    if today_only:
        query = query.where(AgentRun.created_at >= _day_start_utc())
    return float(session.exec(query).one())


def runs_today(session: Session, user_id: int) -> int:
    query = select(func.count()).select_from(AgentRun).where(
        AgentRun.user_id == user_id, AgentRun.created_at >= _day_start_utc()
    )
    return int(session.exec(query).one())


def over_daily_limit(session: Session, user_id: int) -> bool:
    limit = settings.ai_daily_limit_rub
    return limit > 0 and spent_rub(session, user_id, today_only=True) >= limit


def forget_tool_calls(session: Session, ledger_id: int) -> None:
    """Drops the logged arguments/results of a ledger; the cost rows stay. Caller commits."""
    session.exec(delete(AgentToolCall).where(AgentToolCall.ledger_id == ledger_id))

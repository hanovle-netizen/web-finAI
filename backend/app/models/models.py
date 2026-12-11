from datetime import date as date_
from datetime import datetime, timezone
from datetime import time as time_
from typing import Optional

from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    username: str = Field(index=True, unique=True)
    hashed_password: str
    created_at: datetime = Field(default_factory=utcnow)


class Ledger(SQLModel, table=True):
    """A separate book of accounts — e.g. "Личное" vs "ИП" — with its own balance,
    transactions and budgets, so business money never mixes into personal totals."""

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    name: str
    kind: str = "personal"  # "personal" | "business" — cosmetic, drives default icon/color
    is_default: bool = False
    created_at: datetime = Field(default_factory=utcnow)


class Project(SQLModel, table=True):
    """A sub-breakdown within a ledger — e.g. "Дом на сутки", a specific employee —
    for per-project charts inside a (usually business) ledger."""

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    name: str
    is_active: bool = True
    created_at: datetime = Field(default_factory=utcnow)


class Category(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    name: str
    type: str  # "income" | "expense"
    icon: str = "money"
    color: str = "#6C5CE7"
    is_default: bool = False


class Transaction(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    category_id: int = Field(foreign_key="category.id", index=True)
    project_id: Optional[int] = Field(default=None, foreign_key="project.id", index=True)
    amount: float
    type: str  # "income" | "expense"
    date: date_ = Field(default_factory=lambda: datetime.now(timezone.utc).date(), index=True)
    description: Optional[str] = None
    source: str = "manual"  # "manual" | "ai"
    created_at: datetime = Field(default_factory=utcnow)


class Budget(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    category_id: int = Field(foreign_key="category.id", index=True)
    period: str = Field(index=True)  # "YYYY-MM"
    planned_amount: float


class RecurringPlan(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    category_id: int = Field(foreign_key="category.id", index=True)
    type: str  # "income" | "expense"
    amount: float
    day_of_month: int  # 1-31, clamped to the last day of shorter months
    description: Optional[str] = None
    is_active: bool = True
    created_at: datetime = Field(default_factory=utcnow)


class RecurringTask(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    text: str
    title: Optional[str] = None
    priority: Optional[str] = None  # "low" | "medium" | "high"
    recur_type: str  # "daily" | "weekly" | "monthly"
    # weekly: 1-7 (Mon..Sun, matches Dart DateTime.weekday and Python date.isoweekday() —
    # no conversion needed between stacks); monthly: 1-31, clamped to the last day of
    # shorter months like RecurringPlan.day_of_month; null when recur_type == "daily".
    recur_day: Optional[int] = None
    is_active: bool = True
    created_at: datetime = Field(default_factory=utcnow)


class Note(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    date: Optional[date_] = Field(default=None, index=True)
    # Meaningful only alongside a date — a bare time with no day doesn't mean anything.
    # Kept separate from `date` (rather than a single datetime) so the existing
    # day-matching logic (calendar membership, recurring rules) never has to think
    # about time-of-day at all.
    time: Optional[time_] = None
    title: Optional[str] = None
    text: str
    is_task: bool = False
    status: str = "todo"  # "todo" | "in_progress" | "done" — meaningful only when is_task
    priority: Optional[str] = None  # "low" | "medium" | "high" — meaningful only when is_task
    # Set when this note was materialized from a RecurringTask rule for a specific day —
    # lets the calendar tell "already materialized today" from "still virtual".
    recurring_task_id: Optional[int] = Field(default=None, foreign_key="recurringtask.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)


class ChatMessage(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    role: str  # "user" | "assistant"
    content: str
    actions_json: Optional[str] = None  # JSON-encoded list of {type, detail}
    # JSON-encoded list of paths under settings.chat_images_dir (relative, e.g.
    # "3/ab12....jpg") — only ever set on a "user" message that sent a photo.
    image_paths: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow)


class BankOperation(SQLModel, table=True):
    """One operation pulled from a T-Business bank statement, held for manual review
    before it becomes a real Transaction. Business-account feeds are mostly bare transfers
    with no usable category signal (see purpose/counterparty), so auto-committing them
    would just be guessing — the user picks a category per operation instead."""

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True)
    external_id: str = Field(index=True)  # bank's operationId — dedupes across repeated syncs
    date: date_ = Field(index=True)
    amount: float
    type: str  # "income" | "expense"
    counterparty: Optional[str] = None
    purpose: Optional[str] = None
    status: str = Field(default="pending", index=True)  # "pending" | "imported" | "skipped"
    transaction_id: Optional[int] = Field(default=None, foreign_key="transaction.id")
    fetched_at: datetime = Field(default_factory=utcnow)


class LedgerMemory(SQLModel, table=True):
    """A running, model-written summary of things worth remembering about this ledger's
    conversations (categorization habits, recurring context) — kept short by re-summarizing
    every N messages instead of letting raw chat history grow without bound."""

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(foreign_key="ledger.id", index=True, unique=True)
    summary: str = ""
    message_count_at_last_summary: int = 0
    updated_at: datetime = Field(default_factory=utcnow)


class AgentRun(SQLModel, table=True):
    """One pass of the AI assistant (a chat turn or a memory summary): what it cost and how it
    ended. Kept when a ledger is deleted — the money was spent either way."""

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    ledger_id: int = Field(index=True)
    kind: str = "chat"  # "chat" | "memory"
    model: str
    llm_calls: int = 0
    input_tokens: int = 0
    cached_tokens: int = 0  # part of input_tokens the provider served from its prompt cache
    output_tokens: int = 0
    cost_rub: float = 0
    duration_ms: int = 0
    status: str = "ok"  # "ok" | "failed" | "error" | "limit"
    error: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow, index=True)


class AgentToolCall(SQLModel, table=True):
    """A single tool invocation inside a run. Holds the user's data (arguments, results), so it
    is wiped together with the chat history or the ledger."""

    id: Optional[int] = Field(default=None, primary_key=True)
    run_id: int = Field(foreign_key="agentrun.id", index=True)
    ledger_id: int = Field(index=True)
    name: str
    args_json: str
    result_json: str
    ok: bool = True
    created_at: datetime = Field(default_factory=utcnow)

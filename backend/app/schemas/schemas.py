from datetime import date as date_
from datetime import datetime
from datetime import time as time_
from typing import Annotated, ClassVar, Literal, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

TxType = Literal["income", "expense"]
TaskStatus = Literal["todo", "in_progress", "done"]
TaskPriority = Literal["low", "medium", "high"]
RecurType = Literal["daily", "weekly", "monthly"]
PERIOD_PATTERN = r"^[1-9]\d{3}-(0[1-9]|1[0-2])$"


class Patch(BaseModel):
    """Частичная правка: пропущенное поле не меняется, а null принимается только там,
    где колонка его допускает, — иначе база падала с ошибкой 500."""

    nullable: ClassVar[set[str]] = set()

    @model_validator(mode="after")
    def _no_null_for_required(self):
        for name in self.model_fields_set - self.nullable:
            if getattr(self, name) is None:
                raise ValueError(f"Поле {name} не может быть пустым")
        return self


# --- auth ---
def _fits_bcrypt(value: str) -> str:
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Пароль слишком длинный")
    return value


NewPassword = Annotated[str, Field(min_length=8), AfterValidator(_fits_bcrypt)]


class RegisterRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: NewPassword


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: NewPassword


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


# --- ledgers & projects ---
class LedgerCreate(BaseModel):
    name: str
    kind: Literal["personal", "business"] = "personal"


class LedgerUpdate(Patch):
    name: Optional[str] = None


class LedgerRead(BaseModel):
    id: int
    name: str
    kind: str
    is_default: bool


class ProjectCreate(BaseModel):
    ledger_id: int
    name: str


class ProjectUpdate(Patch):
    name: Optional[str] = None
    is_active: Optional[bool] = None


class ProjectRead(BaseModel):
    id: int
    ledger_id: int
    name: str
    is_active: bool


# --- categories ---
class CategoryCreate(BaseModel):
    name: str
    type: TxType
    icon: str = "money"
    color: str = "#6C5CE7"


class CategoryUpdate(Patch):
    name: Optional[str] = None
    icon: Optional[str] = None
    color: Optional[str] = None


class CategoryRead(BaseModel):
    id: int
    name: str
    type: TxType
    icon: str
    color: str
    is_default: bool


class CategoryUsage(BaseModel):
    transactions: int
    budgets: int
    recurring_plans: int

    @property
    def total(self) -> int:
        return self.transactions + self.budgets + self.recurring_plans


class LedgerContents(BaseModel):
    transactions: int
    notes: int
    budgets: int
    recurring_plans: int
    recurring_tasks: int
    projects: int
    chat_messages: int

    @property
    def total(self) -> int:
        return (
            self.transactions
            + self.notes
            + self.budgets
            + self.recurring_plans
            + self.recurring_tasks
            + self.projects
            + self.chat_messages
        )


# --- transactions ---
class TransactionCreate(BaseModel):
    ledger_id: int
    amount: float = Field(gt=0)
    type: TxType
    category_id: int
    project_id: Optional[int] = None
    date: Optional[date_] = None
    description: Optional[str] = None


class TransactionUpdate(Patch):
    nullable: ClassVar[set[str]] = {"project_id", "description"}

    amount: Optional[float] = Field(default=None, gt=0)
    category_id: Optional[int] = None
    project_id: Optional[int] = None
    date: Optional[date_] = None
    description: Optional[str] = None


class TransactionRead(BaseModel):
    id: int
    ledger_id: int
    amount: float
    type: TxType
    category_id: int
    project_id: Optional[int]
    date: date_
    description: Optional[str]
    source: str
    created_at: datetime


# --- budgets ---
class BudgetUpsert(BaseModel):
    ledger_id: int
    category_id: int
    period: str = Field(pattern=PERIOD_PATTERN)  # YYYY-MM
    planned_amount: float = Field(ge=0)


class BudgetRead(BaseModel):
    id: int
    ledger_id: int
    category_id: int
    period: str
    planned_amount: float


# --- recurring plans ---
class RecurringPlanUpsert(BaseModel):
    ledger_id: int
    category_id: int
    amount: float = Field(gt=0)
    day_of_month: int = Field(ge=1, le=31)
    description: Optional[str] = None


class RecurringPlanUpdate(Patch):
    nullable: ClassVar[set[str]] = {"description"}

    amount: Optional[float] = Field(default=None, gt=0)
    day_of_month: Optional[int] = Field(default=None, ge=1, le=31)
    description: Optional[str] = None
    category_id: Optional[int] = None
    # Lets the chat's "cancel a deletion" undo button reactivate a plan the AI deactivated —
    # delete_recurring_plan is a soft-delete (is_active=False), so undo just flips it back.
    is_active: Optional[bool] = None


class RecurringPlanRead(BaseModel):
    id: int
    ledger_id: int
    category_id: int
    type: TxType
    amount: float
    day_of_month: int
    description: Optional[str]
    is_active: bool
    created_at: datetime


# --- recurring tasks ---
class RecurringTaskCreate(BaseModel):
    ledger_id: int
    text: str
    title: Optional[str] = None
    priority: Optional[TaskPriority] = None
    recur_type: RecurType
    recur_day: Optional[int] = Field(default=None, ge=1, le=31)


class RecurringTaskUpdate(Patch):
    nullable: ClassVar[set[str]] = {"title", "priority", "recur_day"}

    text: Optional[str] = None
    title: Optional[str] = None
    priority: Optional[TaskPriority] = None
    recur_type: Optional[RecurType] = None
    recur_day: Optional[int] = Field(default=None, ge=1, le=31)
    # Undo for the chat's delete_recurring_task — same soft-delete-then-flip-back pattern
    # as RecurringPlanUpdate.is_active.
    is_active: Optional[bool] = None


class RecurringTaskRead(BaseModel):
    id: int
    ledger_id: int
    text: str
    title: Optional[str]
    priority: Optional[str]
    recur_type: str
    recur_day: Optional[int]
    is_active: bool


class RecurringTaskMaterialize(BaseModel):
    date: date_
    status: Optional[TaskStatus] = "todo"


# --- notes ---
class NoteCreate(BaseModel):
    ledger_id: int
    text: str
    title: Optional[str] = None
    date: Optional[date_] = None
    time: Optional[time_] = None
    is_task: bool = False
    status: TaskStatus = "todo"
    priority: Optional[TaskPriority] = None


class NoteUpdate(Patch):
    nullable: ClassVar[set[str]] = {"title", "date", "time", "priority"}

    text: Optional[str] = None
    title: Optional[str] = None
    date: Optional[date_] = None
    time: Optional[time_] = None
    is_task: Optional[bool] = None
    status: Optional[TaskStatus] = None
    priority: Optional[TaskPriority] = None


class NoteRead(BaseModel):
    id: int
    ledger_id: int
    date: Optional[date_]
    time: Optional[time_]
    title: Optional[str]
    text: str
    is_task: bool
    status: str
    priority: Optional[str]
    recurring_task_id: Optional[int]
    created_at: datetime


# --- stats ---
class CategoryStat(BaseModel):
    category_id: int
    category_name: str
    type: TxType
    icon: str
    color: str
    planned: float
    actual: float
    diff: float
    percent_used: Optional[float] = None


class ProjectStat(BaseModel):
    project_id: int
    project_name: str
    actual: float


class SummaryResponse(BaseModel):
    period: str
    total_income: float
    total_expense: float
    balance: float
    by_category: list[CategoryStat]
    by_project: list[ProjectStat] = []


class TimeseriesPoint(BaseModel):
    date: date_
    income: float
    expense: float
    balance: float


class BudgetHole(BaseModel):
    category_id: int
    category_name: str
    icon: str
    severity: Literal["over_budget", "projected_overspend", "no_budget_set", "income_shortfall"]
    planned: float
    actual: float
    projected_month_end: Optional[float] = None
    message: str


class BudgetHolesResponse(BaseModel):
    period: str
    holes: list[BudgetHole]
    projected_balance: float


# --- ai chat ---
class ChatRequest(BaseModel):
    ledger_id: int
    message: str = ""
    images: Optional[list[str]] = None  # full data URLs: "data:image/jpeg;base64,..."


class ChatAction(BaseModel):
    type: str
    detail: str
    # Set when the action created/changed a specific transaction — lets the chat bubble
    # open that operation for editing instead of being a dead end.
    transaction_id: Optional[int] = None
    # Same idea for a note — opens the note editor directly.
    note_id: Optional[int] = None
    # For budget/recurring-plan actions there's no dedicated editor screen; tapping the
    # chip instead opens that category's detail sheet in Бюджет, which is where those are edited.
    category_id: Optional[int] = None
    # A snapshot of what a delete_transaction/delete_recurring_plan action just removed —
    # deletion is an action like any other, so it needs to be undoable too, not just adds.
    restore_data: Optional[dict] = None
    # Persisted server-side (not just in the chat screen's local state) — otherwise leaving
    # and reopening the chat forgets a cancellation ever happened, and nothing stops the
    # user from cancelling (undoing) the same action a second time.
    cancelled: bool = False
    # A proposed change that has NOT happened yet: it runs only through the confirm endpoint,
    # using the tool, args and target snapshot saved here.
    pending: bool = False
    tool: Optional[str] = None
    args: Optional[dict] = None
    snapshot: Optional[dict] = None


class ChatResponse(BaseModel):
    reply: str
    actions: list[ChatAction] = []
    # None when the reply was a failed-attempt fallback, which is deliberately never
    # persisted (see ai_agent.py) — there's no message to cancel an action on in that case.
    message_id: Optional[int] = None


class ChatHistoryItem(BaseModel):
    id: int
    role: str
    content: str
    created_at: datetime
    actions: list[ChatAction] = []
    # Paths under GET /ai/chat-images/ — see app.services.chat_images. Only ever
    # populated on a "user" message that sent a photo.
    images: list[str] = []


# --- bank sync ---
class BankOperationRead(BaseModel):
    # Список в ответе синхронизации собирается прямо из записей базы.
    model_config = ConfigDict(from_attributes=True)

    id: int
    ledger_id: int
    date: date_
    amount: float
    type: TxType
    counterparty: Optional[str]
    purpose: Optional[str]
    status: str
    transaction_id: Optional[int]


class BankOperationConfirm(BaseModel):
    category_id: int
    project_id: Optional[int] = None
    description: Optional[str] = None


class BankSyncResult(BaseModel):
    fetched: int
    added: int
    pending: list[BankOperationRead]


class LedgerMemoryRead(BaseModel):
    summary: str
    updated_at: datetime


class LedgerMemoryUpdate(BaseModel):
    summary: str


class SpendingCategoryCompare(BaseModel):
    category_id: int
    category_name: str
    icon: str
    color: str
    actual: float  # spent in this category up to the same day of the month
    average: float  # average spent in this category up to that day in earlier months
    diff: float  # actual - average (negative = below average)


class SpendingComparison(BaseModel):
    period: str
    day: int  # "up to day N" — today for the current month, month end for a past one
    days_in_month: int
    spent_to_date: float
    average_to_date: float
    diff: float  # spent_to_date - average_to_date
    months_compared: int  # how many earlier months fed the average (0 = no baseline yet)
    current_cumulative: list[float]  # index i = total spent by end of day i+1, up to `day`
    average_cumulative: list[float]  # same, averaged over earlier months, full month length
    below: list[SpendingCategoryCompare]
    above: list[SpendingCategoryCompare]


# --- ai journal ---
class AiUsage(BaseModel):
    today_rub: float
    total_rub: float
    daily_limit_rub: float  # 0 = no limit
    runs_today: int


class AiToolCallRead(BaseModel):
    name: str
    args_json: str
    result_json: str
    ok: bool


class AiRunRead(BaseModel):
    id: int
    ledger_id: int
    kind: str
    model: str
    llm_calls: int
    input_tokens: int
    cached_tokens: int
    output_tokens: int
    cost_rub: float
    duration_ms: int
    status: str
    error: Optional[str]
    created_at: datetime
    tool_calls: list[AiToolCallRead] = []

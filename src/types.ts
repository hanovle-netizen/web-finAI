// Типы ответов API — по backend/app/schemas/schemas.py. Даты приходят строками «ГГГГ-ММ-ДД».

export type TxType = 'income' | 'expense';
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';
export type RecurType = 'daily' | 'weekly' | 'monthly';
export type LedgerKind = 'personal' | 'business';

export interface Ledger { id: number; name: string; kind: LedgerKind; is_default: boolean }
export interface Project { id: number; ledger_id: number; name: string; is_active: boolean }
export interface Category { id: number; name: string; type: TxType; icon: string; color: string; is_default: boolean }
export interface CategoryUsage { transactions: number; budgets: number; recurring_plans: number }

export interface LedgerContents {
  transactions: number; notes: number; budgets: number; recurring_plans: number;
  recurring_tasks: number; projects: number; chat_messages: number;
}

export interface Transaction {
  id: number; ledger_id: number; amount: number; type: TxType; category_id: number;
  project_id: number | null; date: string; description: string | null; source: string;
}

export interface Budget { id: number; ledger_id: number; category_id: number; period: string; planned_amount: number }

export interface RecurringPlan {
  id: number; ledger_id: number; category_id: number; type: TxType; amount: number;
  day_of_month: number; description: string | null; is_active: boolean; created_at: string;
}

export interface RecurringTask {
  id: number; ledger_id: number; text: string; title: string | null; priority: TaskPriority | null;
  recur_type: RecurType; recur_day: number | null; is_active: boolean;
}

export interface Note {
  id: number; ledger_id: number; date: string | null; time: string | null; title: string | null;
  text: string; is_task: boolean; status: TaskStatus; priority: TaskPriority | null;
  recurring_task_id: number | null;
}

export interface CategoryStat {
  category_id: number; category_name: string; type: TxType; icon: string; color: string;
  planned: number; actual: number; diff: number; percent_used: number | null;
}

export interface ProjectStat { project_id: number; project_name: string; actual: number }

export interface Summary {
  period: string; total_income: number; total_expense: number; balance: number;
  by_category: CategoryStat[]; by_project: ProjectStat[];
}

export interface TimeseriesPoint { date: string; income: number; expense: number; balance: number }

export interface BudgetHole {
  category_id: number; category_name: string; icon: string;
  severity: 'over_budget' | 'projected_overspend' | 'no_budget_set' | 'income_shortfall';
  planned: number; actual: number; projected_month_end: number | null; message: string;
}

export interface BudgetHoles { period: string; holes: BudgetHole[]; projected_balance: number }

export interface SpendingCategoryCompare {
  category_id: number; category_name: string; icon: string; color: string;
  actual: number; average: number; diff: number;
}

export interface SpendingComparison {
  period: string; day: number; days_in_month: number; spent_to_date: number; average_to_date: number;
  diff: number; months_compared: number; current_cumulative: number[]; average_cumulative: number[];
  below: SpendingCategoryCompare[]; above: SpendingCategoryCompare[];
}

export interface BankOperation {
  id: number; ledger_id: number; date: string; amount: number; type: TxType;
  counterparty: string | null; purpose: string | null; status: string; transaction_id: number | null;
}

export interface BankSyncResult { fetched: number; added: number; pending: BankOperation[] }

export interface ChatAction {
  type: string; detail: string;
  transaction_id: number | null; note_id: number | null; category_id: number | null;
  restore_data: Record<string, unknown> | null;
  cancelled: boolean; pending: boolean;
}

export interface ChatResponse { reply: string; actions: ChatAction[]; message_id: number | null }

export interface ChatHistoryItem {
  id: number; role: 'user' | 'assistant'; content: string; actions: ChatAction[]; images: string[];
}

export interface ChatMessage {
  key: string;
  id: number | null;
  role: 'user' | 'assistant';
  content: string;
  actions: ChatAction[];
  images: string[];
  isError: boolean;
}

export interface LedgerMemory { summary: string; updated_at: string }

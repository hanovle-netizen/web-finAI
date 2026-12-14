import type {
  BankOperation, Budget, BudgetHoles, Category, ChatHistoryItem, Ledger, Note, Project, RecurringPlan,
  RecurringTask, SpendingComparison, Summary, Transaction,
} from '../src/types';

export const ledger = (over: Partial<Ledger> = {}): Ledger => ({ id: 1, name: 'Личное', kind: 'personal', is_default: true, ...over });
export const business = (): Ledger => ledger({ id: 2, name: 'ИП', kind: 'business', is_default: false });

export const category = (over: Partial<Category> = {}): Category =>
  ({ id: 1, name: 'Продукты', type: 'expense', icon: 'shopping_cart', color: '#00B894', is_default: true, ...over });
export const categories = (): Category[] => [
  category(),
  category({ id: 2, name: 'Транспорт', icon: 'car', color: '#0984E3', is_default: false }),
  category({ id: 3, name: 'Зарплата', type: 'income', icon: 'money', color: '#6C5CE7' }),
];

export const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: 10, ledger_id: 1, amount: 540, type: 'expense', category_id: 1, project_id: null, date: '2026-12-14',
  description: 'молоко', source: 'manual', ...over,
});

export const budget = (over: Partial<Budget> = {}): Budget =>
  ({ id: 5, ledger_id: 1, category_id: 1, period: '2026-12', planned_amount: 10000, ...over });

export const plan = (over: Partial<RecurringPlan> = {}): RecurringPlan => ({
  id: 7, ledger_id: 1, category_id: 2, type: 'expense', amount: 299, day_of_month: 14, description: 'Проездной',
  is_active: true, created_at: '2026-10-01T00:00:00', ...over,
});

export const rule = (over: Partial<RecurringTask> = {}): RecurringTask => ({
  id: 8, ledger_id: 1, text: 'Полить цветы', title: null, priority: 'low', recur_type: 'daily', recur_day: null,
  is_active: true, ...over,
});

export const note = (over: Partial<Note> = {}): Note => ({
  id: 20, ledger_id: 1, date: '2026-12-14', time: null, title: null, text: 'Купить подарок', is_task: false,
  status: 'todo', priority: null, recurring_task_id: null, ...over,
});

export const project = (over: Partial<Project> = {}): Project => ({ id: 4, ledger_id: 1, name: 'Ремонт', is_active: true, ...over });

export const summary = (over: Partial<Summary> = {}): Summary => ({
  period: '2026-12', total_income: 80000, total_expense: 25000, balance: 55000,
  by_category: [
    { category_id: 1, category_name: 'Продукты', type: 'expense', icon: 'shopping_cart', color: '#00B894', planned: 10000, actual: 9000, diff: 1000, percent_used: 90 },
    { category_id: 2, category_name: 'Транспорт', type: 'expense', icon: 'car', color: '#0984E3', planned: 0, actual: 3000, diff: -3000, percent_used: null },
  ],
  by_project: [{ project_id: 4, project_name: 'Ремонт', actual: -1500 }],
  ...over,
});

export const holes = (): BudgetHoles => ({
  period: '2026-12', projected_balance: 100,
  holes: [{ category_id: 1, category_name: 'Продукты', icon: 'shopping_cart', severity: 'over_budget', planned: 100, actual: 200, projected_month_end: null, message: 'Продукты: перерасход' }],
});

export const comparison = (over: Partial<SpendingComparison> = {}): SpendingComparison => ({
  period: '2026-12', day: 14, days_in_month: 31, spent_to_date: 9000, average_to_date: 12000, diff: -3000,
  months_compared: 3, current_cumulative: [100, 900, 9000], average_cumulative: [200, 1200, 12000],
  below: [{ category_id: 1, category_name: 'Продукты', icon: 'shopping_cart', color: '#00B894', actual: 1, average: 3, diff: -2 }],
  above: [{ category_id: 2, category_name: 'Транспорт', icon: 'car', color: '#0984E3', actual: 5, average: 3, diff: 2 }],
  ...over,
});

export const chatItem = (over: Partial<ChatHistoryItem> = {}): ChatHistoryItem =>
  ({ id: 30, role: 'assistant', content: 'Записал', actions: [], images: [], ...over });

export const action = (over: Partial<ChatHistoryItem['actions'][number]> = {}): ChatHistoryItem['actions'][number] => ({
  type: 'add_transaction', detail: 'Трата 540 ₽', transaction_id: 10, note_id: null, category_id: null,
  restore_data: null, cancelled: false, pending: false, ...over,
});

export const bankOp = (over: Partial<BankOperation> = {}): BankOperation => ({
  id: 40, ledger_id: 2, date: '2026-12-10', amount: 1200, type: 'expense', counterparty: 'ООО Ромашка',
  purpose: 'Оплата по счёту', status: 'pending', transaction_id: null, ...over,
});

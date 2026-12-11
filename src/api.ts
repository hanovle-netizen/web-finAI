import type {
  BankOperation, BankSyncResult, Budget, BudgetHoles, Category, CategoryUsage, ChatHistoryItem,
  ChatResponse, Ledger, LedgerContents, LedgerMemory, Note, Project, RecurringPlan, RecurringTask,
  SpendingComparison, Summary, TimeseriesPoint, Transaction, TxType,
} from './types';

export const BASE_URL: string = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');

/** Ошибка API. `code` — код из реестра бэкенда (docs/error-codes.md). */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code = '') {
    super(message);
    this.name = 'ApiError';
  }
}

export class ApiCancelled extends Error {}

const TOKEN_KEY = 'access_token';
export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export function setToken(token: string | null): void {
  if (token === null) localStorage.removeItem(TOKEN_KEY);
  else localStorage.setItem(TOKEN_KEY, token);
}

type Query = Record<string, string | number | boolean | null | undefined>;

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  query?: Query;
  json?: unknown;
  form?: Record<string, string>;
  signal?: AbortSignal;
}

const OFFLINE = 'Не удалось подключиться к серверу. Проверь адрес сервера в настройках и что бэкенд запущен.';
const TIMEOUT = 'Сервер долго не отвечает (ИИ может думать до пары минут на бесплатной модели). Попробуй ещё раз.';

async function send(path: string, options: Options = {}): Promise<Response> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  const url = BASE_URL + path + (params.size ? `?${params}` : '');
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = new URLSearchParams(options.form);
  }

  const timeout = AbortSignal.timeout(180_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(url, { method: options.method ?? 'GET', headers, body, signal });
  } catch {
    if (options.signal?.aborted) throw new ApiCancelled('Отменено пользователем');
    throw new ApiError(timeout.aborted ? TIMEOUT : OFFLINE, 0);
  }
  if (response.ok) return response;

  let message = `Ошибка сервера (${response.status})`;
  let code = '';
  try {
    const data = (await response.json()) as { detail?: unknown; code?: string };
    code = data.code ?? '';
    if (data.detail) message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
  } catch {
    // Ответ не в JSON (например, страница ошибки прокси) — остаётся сообщение со статусом.
  }
  throw new ApiError(message, response.status, code);
}

async function call<T>(path: string, options: Options = {}): Promise<T> {
  const response = await send(path, options);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const del = (path: string, query?: Query) => send(path, { method: 'DELETE', query }).then(() => undefined);
const post = <T>(path: string, json?: unknown) => call<T>(path, { method: 'POST', json });
const put = <T>(path: string, json: unknown) => call<T>(path, { method: 'PUT', json });

export interface TransactionInput {
  ledger_id: number; amount: number; type: TxType; category_id: number;
  project_id?: number | null; date?: string; description?: string | null;
}

export type NoteInput = Partial<Omit<Note, 'id' | 'recurring_task_id'>>;
export type RecurringTaskInput = Partial<Omit<RecurringTask, 'id'>>;
type ByLedger = { ledger_id: number };

export const api = {
  register: (username: string, password: string) =>
    post<{ access_token: string }>('/auth/register', { username, password }),
  login: (username: string, password: string) =>
    call<{ access_token: string }>('/auth/login', { method: 'POST', form: { username, password } }),
  changePassword: (current_password: string, new_password: string) =>
    post<unknown>('/auth/change-password', { current_password, new_password }),

  ledgers: () => call<Ledger[]>('/ledgers'),
  ledgerContents: (id: number) => call<LedgerContents>(`/ledgers/${id}/contents`),
  createLedger: (name: string, kind: string) => post<Ledger>('/ledgers', { name, kind }),
  updateLedger: (id: number, name: string) => put<Ledger>(`/ledgers/${id}`, { name }),
  deleteLedger: (id: number, force = false) => del(`/ledgers/${id}`, { force: force || undefined }),

  projects: (ledger_id: number) => call<Project[]>('/projects', { query: { ledger_id } }),
  createProject: (ledger_id: number, name: string) => post<Project>('/projects', { ledger_id, name }),
  updateProject: (id: number, name: string) => put<Project>(`/projects/${id}`, { name }),
  deleteProject: (id: number) => del(`/projects/${id}`),

  categories: () => call<Category[]>('/categories'),
  createCategory: (data: { name: string; type: TxType; icon: string; color: string }) =>
    post<Category>('/categories', data),
  updateCategory: (id: number, data: { name?: string; icon?: string; color?: string }) =>
    put<Category>(`/categories/${id}`, data),
  categoryUsage: (id: number) => call<CategoryUsage>(`/categories/${id}/usage`),
  deleteCategory: (id: number, move_to?: number) => del(`/categories/${id}`, { move_to }),

  transactions: (query: ByLedger & Query) => call<Transaction[]>('/transactions', { query }),
  transaction: (id: number) => call<Transaction>(`/transactions/${id}`),
  createTransaction: (data: TransactionInput) => post<Transaction>('/transactions', data),
  updateTransaction: (id: number, data: Partial<TransactionInput>) => put<Transaction>(`/transactions/${id}`, data),
  deleteTransaction: (id: number) => del(`/transactions/${id}`),
  exportCsv: (query: ByLedger & Query) => send('/transactions/export', { query }).then((r) => r.text()),

  budgets: (ledger_id: number, period: string) => call<Budget[]>('/budgets', { query: { ledger_id, period } }),
  upsertBudget: (data: { ledger_id: number; category_id: number; period: string; planned_amount: number }) =>
    post<Budget>('/budgets', data),
  deleteBudget: (id: number) => del(`/budgets/${id}`),

  recurringPlans: (ledger_id: number) => call<RecurringPlan[]>('/recurring-plans', { query: { ledger_id } }),
  upsertRecurringPlan: (data: {
    ledger_id: number; category_id: number; amount: number; day_of_month: number; description?: string;
  }) => post<RecurringPlan>('/recurring-plans', data),
  updateRecurringPlan: (id: number, data: {
    amount?: number; day_of_month?: number; description?: string; is_active?: boolean;
  }) => put<RecurringPlan>(`/recurring-plans/${id}`, data),
  deleteRecurringPlan: (id: number) => del(`/recurring-plans/${id}`),

  notes: (ledger_id: number, date_from?: string, date_to?: string) =>
    call<Note[]>('/notes', { query: { ledger_id, date_from, date_to } }),
  createNote: (data: NoteInput) => post<Note>('/notes', data),
  updateNote: (id: number, data: NoteInput) => put<Note>(`/notes/${id}`, data),
  deleteNote: (id: number) => del(`/notes/${id}`),

  recurringTasks: (ledger_id: number) => call<RecurringTask[]>('/recurring-tasks', { query: { ledger_id } }),
  createRecurringTask: (data: RecurringTaskInput) => post<RecurringTask>('/recurring-tasks', data),
  updateRecurringTask: (id: number, data: RecurringTaskInput) => put<RecurringTask>(`/recurring-tasks/${id}`, data),
  deleteRecurringTask: (id: number) => del(`/recurring-tasks/${id}`),
  materializeRecurringTask: (id: number, date: string, status: string) =>
    post<Note>(`/recurring-tasks/${id}/materialize`, { date, status }),

  summary: (ledger_id: number, period: string) => call<Summary>('/stats/summary', { query: { ledger_id, period } }),
  timeseries: (ledger_id: number, period: string) =>
    call<TimeseriesPoint[]>('/stats/timeseries', { query: { ledger_id, period } }),
  spendingComparison: (ledger_id: number, period: string) =>
    call<SpendingComparison>('/stats/spending-comparison', { query: { ledger_id, period } }),
  budgetHoles: (ledger_id: number, period: string) =>
    call<BudgetHoles>('/stats/budget-holes', { query: { ledger_id, period } }),

  chat: (ledger_id: number, message: string, images: string[], signal: AbortSignal) =>
    call<ChatResponse>('/ai/chat', {
      method: 'POST', signal, json: { ledger_id, message, ...(images.length ? { images } : {}) },
    }),
  chatHistory: (ledger_id: number, limit: number, before_id?: number) =>
    call<ChatHistoryItem[]>('/ai/history', { query: { ledger_id, limit, before_id } }),
  clearChat: (ledger_id: number) => del('/ai/history', { ledger_id }),
  decideAction: (message_id: number, index: number, yes: boolean) =>
    post<ChatHistoryItem>(`/ai/history/${message_id}/actions/${index}/${yes ? 'confirm' : 'cancel'}`),
  chatImage: (path: string) => send(path).then((r) => r.blob()),

  memory: (ledger_id: number) => call<LedgerMemory>(`/ledgers/${ledger_id}/memory`),
  updateMemory: (ledger_id: number, summary: string) => put<unknown>(`/ledgers/${ledger_id}/memory`, { summary }),
  clearMemory: (ledger_id: number) => del(`/ledgers/${ledger_id}/memory`),

  bankSync: (ledger_id: number) => call<BankSyncResult>('/bank/sync', { method: 'POST', query: { ledger_id } }),
  bankPending: (ledger_id: number) => call<BankOperation[]>('/bank/pending', { query: { ledger_id } }),
  confirmBankOperation: (id: number, data: { category_id: number; project_id?: number | null; description?: string }) =>
    post<BankOperation>(`/bank/operations/${id}/confirm`, data),
  skipBankOperation: (id: number) => post<BankOperation>(`/bank/operations/${id}/skip`),
};

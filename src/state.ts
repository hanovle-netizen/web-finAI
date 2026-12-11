// Состояние приложения — перенос mobile/lib/state/app_state.dart.
import { ApiCancelled, ApiError, api, getToken, setToken, type NoteInput, type RecurringTaskInput, type TransactionInput } from './api';
import { fromIso, periodOf, toIso, daysInMonth } from './format';
import { render } from './render';
import type {
  BankOperation, Budget, BudgetHoles, Category, ChatAction, ChatMessage, Ledger, Note, Project,
  RecurringPlan, RecurringTask, SpendingComparison, Summary, TimeseriesPoint, Transaction, TxType,
} from './types';

export type ThemeMode = 'system' | 'light' | 'dark';

const LEDGER_KEY = 'current_ledger_id';
const THEME_KEY = 'theme_mode';
const CHAT_PAGE = 50;

const storedTheme = localStorage.getItem(THEME_KEY);

function emptyLedgerData() {
  return {
    projects: [] as Project[],
    transactions: [] as Transaction[],
    budgets: [] as Budget[],
    recurringPlans: [] as RecurringPlan[],
    recurringTasks: [] as RecurringTask[],
    notes: [] as Note[],
    /** Все заметки без даты — для блока «Без даты» в календаре. */
    undated: [] as Note[],
    summary: null as Summary | null,
    timeseries: [] as TimeseriesPoint[],
    spendingComparison: null as SpendingComparison | null,
    budgetHoles: null as BudgetHoles | null,
    chatMessages: [] as ChatMessage[],
    hasMoreChat: false,
    loadingOlderChat: false,
    ledgerMemory: '',
    bankPending: [] as BankOperation[],
  };
}

export const state = {
  initialized: false,
  authenticated: false,
  authError: null as string | null,
  initError: null as string | null,
  loading: false,
  dataError: null as string | null,
  lastFailure: null as string | null,
  themeMode: (storedTheme === 'light' || storedTheme === 'dark' ? storedTheme : 'system') as ThemeMode,
  ledgers: [] as Ledger[],
  currentLedgerId: Number(localStorage.getItem(LEDGER_KEY)) || null,
  categories: [] as Category[],
  period: periodOf(new Date()),
  ...emptyLedgerData(),
};

/** Уведомление внизу экрана задаёт интерфейс — состояние о нём не знает. */
export const notices = { show: (_text: string, _error?: boolean): void => {} };

export const currentLedger = (): Ledger | undefined => state.ledgers.find((l) => l.id === state.currentLedgerId);
export const categoryById = (id: number | null): Category | undefined => state.categories.find((c) => c.id === id);
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function setThemeMode(mode: ThemeMode): void {
  state.themeMode = mode;
  localStorage.setItem(THEME_KEY, mode);
  render();
}

/** Любое изменение идёт через эту обёртку: ошибка всегда становится видимой. */
export async function mutate(action: () => Promise<unknown>, surface = true): Promise<boolean> {
  try {
    await action();
    state.lastFailure = null;
    return true;
  } catch (e) {
    if (e instanceof ApiCancelled) return false;
    if (e instanceof ApiError && e.status === 401) {
      logout();
      return false;
    }
    state.lastFailure = messageOf(e);
    if (surface) notices.show(state.lastFailure, true);
    return false;
  } finally {
    render();
  }
}

function setLedger(id: number | null): void {
  state.currentLedgerId = id;
  if (id === null) localStorage.removeItem(LEDGER_KEY);
  else localStorage.setItem(LEDGER_KEY, String(id));
}

function clearLedgerData(): void {
  chatController?.abort();
  Object.assign(state, emptyLedgerData());
}

/** Выполнить загрузку только для того раздела, что открыт сейчас: опоздавший ответ отбрасывается. */
async function forLedger<T>(load: (ledgerId: number) => Promise<T>, store: (value: T) => void): Promise<void> {
  const ledgerId = state.currentLedgerId;
  if (ledgerId === null) return;
  const period = state.period;
  const value = await load(ledgerId);
  if (state.currentLedgerId !== ledgerId || state.period !== period) return;
  store(value);
  render();
}

export async function loadLedgers(): Promise<void> {
  state.ledgers = await api.ledgers();
  if (state.ledgers.length && !state.ledgers.some((l) => l.id === state.currentLedgerId)) {
    setLedger((state.ledgers.find((l) => l.is_default) ?? state.ledgers[0] as Ledger).id);
  }
  render();
}

export async function loadCategories(): Promise<void> {
  state.categories = await api.categories();
  render();
}

export const loadProjects = () => forLedger(api.projects, (v) => (state.projects = v));
export const loadRecurringPlans = () => forLedger(api.recurringPlans, (v) => (state.recurringPlans = v));
export const loadRecurringTasks = () => forLedger(api.recurringTasks, (v) => (state.recurringTasks = v));
export const loadBudgets = () => forLedger((id) => api.budgets(id, state.period), (v) => (state.budgets = v));

function periodBounds(): [string, string] {
  const first = fromIso(`${state.period}-01`);
  return [toIso(first), `${state.period}-${daysInMonth(first)}`];
}

export const loadTransactions = () => {
  const [date_from, date_to] = periodBounds();
  return forLedger((ledger_id) => api.transactions({ ledger_id, date_from, date_to }), (v) => (state.transactions = v));
};

/** Внутри дня: сначала записи со временем, затем без него. */
export function compareNotes(a: Note, b: Note): number {
  if (!a.time && !b.time) return a.id - b.id;
  if (!a.time) return 1;
  if (!b.time) return -1;
  return a.time.localeCompare(b.time) || a.id - b.id;
}

export const loadNotes = async () => {
  const [from, to] = periodBounds();
  await Promise.all([
    forLedger((id) => api.notes(id, from, to), (v) => (state.notes = v.sort(compareNotes))),
    forLedger((id) => api.notes(id), (v) => {
      state.undated = v.filter((n) => !n.date && !(n.is_task && n.status === 'done'));
    }),
  ]);
};

export const loadStats = () =>
  forLedger(
    (id) =>
      Promise.all([
        api.summary(id, state.period),
        api.timeseries(id, state.period),
        api.budgetHoles(id, state.period),
        // Второстепенный график не должен ронять весь дашборд.
        api.spendingComparison(id, state.period).catch(() => null),
      ]),
    ([summary, timeseries, holes, comparison]) => {
      state.summary = summary;
      state.timeseries = timeseries;
      state.budgetHoles = holes;
      state.spendingComparison = comparison;
    },
  );

const loadMemory = () => forLedger(api.memory, (v) => (state.ledgerMemory = v.summary ?? ''));

const toMessage = (m: { id: number; role: 'user' | 'assistant'; content: string; actions: ChatAction[]; images: string[] }): ChatMessage => ({
  ...m,
  key: `srv-${m.id}`,
  isError: false,
});

export const loadChat = () =>
  forLedger((id) => api.chatHistory(id, CHAT_PAGE), (page) => {
    state.chatMessages = page.map(toMessage);
    state.hasMoreChat = page.length === CHAT_PAGE;
  });

export async function loadOlderChat(): Promise<void> {
  const oldest = state.chatMessages.find((m) => m.id !== null);
  if (!oldest?.id || !state.hasMoreChat || state.loadingOlderChat) return;
  state.loadingOlderChat = true;
  render();
  await mutate(() =>
    forLedger((id) => api.chatHistory(id, CHAT_PAGE, oldest.id as number), (page) => {
      state.chatMessages = [...page.map(toMessage), ...state.chatMessages];
      state.hasMoreChat = page.length === CHAT_PAGE;
    }),
  );
  state.loadingOlderChat = false;
  render();
}

async function loadLedgerScoped(): Promise<void> {
  state.dataError = null;
  render();
  try {
    await Promise.all([
      loadStats(), loadTransactions(), loadNotes(), loadBudgets(), loadRecurringPlans(),
      loadRecurringTasks(), loadProjects(), loadChat(), loadMemory(),
    ]);
  } catch (e) {
    state.dataError = messageOf(e);
    throw e;
  } finally {
    render();
  }
}

export const reloadLedgerData = () => loadLedgerScoped().catch(() => undefined);

async function loadAll(): Promise<void> {
  await loadLedgers();
  await Promise.all([loadCategories(), loadLedgerScoped()]);
}

export async function init(): Promise<void> {
  state.initError = null;
  if (getToken()) {
    try {
      await loadAll();
      state.authenticated = true;
    } catch (e) {
      // 401 — сессия кончилась. Всё остальное — нет связи: токен сохраняем.
      if (e instanceof ApiError && e.status === 401) setToken(null);
      else state.initError = messageOf(e);
    }
  }
  state.initialized = true;
  render();
}

export async function retryInit(): Promise<void> {
  await init();
}

export async function signIn(username: string, password: string, register: boolean): Promise<void> {
  state.authError = null;
  state.loading = true;
  render();
  try {
    const { access_token } = await (register ? api.register : api.login)(username, password);
    setToken(access_token);
    await loadAll();
    state.authenticated = true;
    state.initError = null;
  } catch (e) {
    state.authError = messageOf(e);
  } finally {
    state.loading = false;
    render();
  }
}

export function logout(): void {
  setToken(null);
  setLedger(null);
  clearLedgerData();
  state.authenticated = false;
  state.ledgers = [];
  state.categories = [];
  state.initError = null;
  state.dataError = null;
  render();
}

export async function switchLedger(id: number): Promise<void> {
  if (id === state.currentLedgerId) return;
  setLedger(id);
  clearLedgerData();
  render();
  await reloadLedgerData();
}

export async function setPeriod(period: string): Promise<void> {
  if (period === state.period) return;
  state.period = period;
  render();
  await mutate(() => Promise.all([loadStats(), loadTransactions(), loadNotes(), loadBudgets()]));
}

export const refresh = () =>
  mutate(() =>
    Promise.all([loadStats(), loadTransactions(), loadNotes(), loadBudgets(), loadRecurringPlans(), loadProjects()]),
  );

const ledgerId = (): number => {
  if (state.currentLedgerId === null) throw new Error('Раздел не выбран');
  return state.currentLedgerId;
};

export async function createLedger(name: string, kind: string): Promise<void> {
  let created: Ledger | undefined;
  const ok = await mutate(async () => {
    created = await api.createLedger(name, kind);
    await loadLedgers();
  });
  if (ok && created) await switchLedger(created.id);
}

export const createProject = (name: string) =>
  mutate(async () => {
    await api.createProject(ledgerId(), name);
    await loadProjects();
  });

export const addTransaction = (data: Omit<TransactionInput, 'ledger_id'>, surface = true) =>
  mutate(async () => {
    await api.createTransaction({ ...data, ledger_id: ledgerId() });
    await refresh();
  }, surface);

export const updateTransaction = (id: number, data: Partial<TransactionInput>) =>
  mutate(async () => {
    await api.updateTransaction(id, data);
    await refresh();
  }, false);

export const deleteTransaction = (id: number) =>
  mutate(async () => {
    await api.deleteTransaction(id);
    await refresh();
  }, false);

export async function findTransaction(id: number): Promise<Transaction | null> {
  const local = state.transactions.find((t) => t.id === id);
  return local ?? api.transaction(id).catch(() => null);
}

export const upsertBudget = (category_id: number, planned_amount: number) =>
  mutate(async () => {
    await api.upsertBudget({ ledger_id: ledgerId(), category_id, period: state.period, planned_amount });
    await Promise.all([loadBudgets(), loadStats()]);
  });

export const deleteBudget = (id: number) =>
  mutate(async () => {
    await api.deleteBudget(id);
    await Promise.all([loadBudgets(), loadStats()]);
  });

const afterPlanChange = () => Promise.all([loadRecurringPlans(), loadStats()]);

export const upsertRecurringPlan = (data: { category_id: number; amount: number; day_of_month: number; description?: string }) =>
  mutate(async () => {
    await api.upsertRecurringPlan({ ...data, ledger_id: ledgerId() });
    await afterPlanChange();
  });

export const updateRecurringPlan = (id: number, data: Parameters<typeof api.updateRecurringPlan>[1], surface = true) =>
  mutate(async () => {
    await api.updateRecurringPlan(id, data);
    await afterPlanChange();
  }, surface);

export const deleteRecurringPlan = (id: number) =>
  mutate(async () => {
    await api.deleteRecurringPlan(id);
    await afterPlanChange();
  });

export const addNote = (data: NoteInput, surface = true) =>
  mutate(async () => {
    await api.createNote({ ...data, ledger_id: ledgerId() });
    await loadNotes();
  }, surface);

export const updateNote = (id: number, data: NoteInput, surface = true) =>
  mutate(async () => {
    await api.updateNote(id, data);
    await loadNotes();
  }, surface);

export const deleteNote = (id: number, surface = true) =>
  mutate(async () => {
    await api.deleteNote(id);
    await loadNotes();
  }, surface);

export const materializeRecurringTask = (ruleId: number, date: string) =>
  mutate(async () => {
    await api.materializeRecurringTask(ruleId, date, 'done');
    await loadNotes();
  });

export const changePassword = (current: string, next: string) =>
  mutate(() => api.changePassword(current, next), false);

// ——— чат ———

let chatController: AbortController | null = null;
let localKey = 0;
export const chat = { sending: false };

/** Отправляет сообщение и добавляет ответ. При retry вопрос уже на экране. */
export async function sendChat(text: string, images: string[], appendUser = true): Promise<void> {
  const id = state.currentLedgerId;
  if (id === null || chat.sending) return;
  const push = (m: Partial<ChatMessage> & Pick<ChatMessage, 'role' | 'content'>) =>
    state.chatMessages.push({ key: `local-${++localKey}`, id: null, actions: [], images: [], isError: false, ...m });
  const own = new AbortController();
  chatController = own;
  chat.sending = true;
  if (appendUser) push({ role: 'user', content: text || '📷 Фото', images });
  render();
  try {
    const result = await api.chat(id, text, images, own.signal);
    if (state.currentLedgerId !== id) return;
    // message_id = null — попытка не удалась и в историю сервера не попала.
    push({ role: 'assistant', id: result.message_id, content: result.reply, actions: result.actions, isError: result.message_id === null });
    if (result.actions.length) await refresh();
  } catch (e) {
    if (state.currentLedgerId !== id) return;
    if (e instanceof ApiCancelled) {
      if (appendUser) state.chatMessages.pop();
    } else {
      push({ role: 'assistant', content: `Ошибка: ${messageOf(e)}`, isError: true });
    }
  } finally {
    chat.sending = false;
    render();
  }
}

export const cancelChat = (): void => chatController?.abort();

/** «Подтвердить» / «Отклонить» для предложенного изменения. */
export async function decideAction(message: ChatMessage, index: number, yes: boolean, surface = true): Promise<boolean> {
  const messageId = message.id;
  if (messageId === null) return false;
  const ok = await mutate(async () => {
    const updated = await api.decideAction(messageId, index, yes);
    message.content = updated.content;
    message.actions = updated.actions;
  }, surface);
  // Отказ (уже обработано, запись изменилась) — показываем то, что реально на сервере.
  if (!ok) await mutate(loadChat, false);
  if (ok && yes) await mutate(refresh, false);
  return ok;
}

/** Откат уже выполненного действия ассистента. */
export async function undoAction(message: ChatMessage, index: number): Promise<void> {
  const action = message.actions[index];
  if (!action || message.id === null) return;
  const restore = action.restore_data as Record<string, never> | null;
  let ok = true;
  if (action.type === 'add_transaction' && action.transaction_id) ok = await deleteTransaction(action.transaction_id);
  else if (action.type === 'add_note' && action.note_id) ok = await deleteNote(action.note_id, false);
  else if (action.type === 'delete_transaction' && restore) ok = await addTransaction(restore as never, false);
  else if (action.type === 'delete_note' && restore) ok = await addNote(restore, false);
  else if (action.type === 'delete_recurring_plan' && restore) {
    ok = await updateRecurringPlan(restore['recurring_plan_id'], { is_active: true }, false);
  } else if (action.type === 'delete_recurring_task' && restore) {
    ok = await mutate(() => api.updateRecurringTask(restore['recurring_task_id'], { is_active: true }), false);
  }
  if (!ok) {
    notices.show(state.lastFailure ?? 'Не удалось отменить', true);
    return;
  }
  action.cancelled = true;
  render();
  // Отметка на сервере не даёт отменить одно и то же дважды.
  await mutate(() => api.decideAction(message.id as number, index, false), false);
}

// ——— справочники, банк, память ———

export const createCategory = (data: { name: string; type: TxType; icon: string; color: string }) =>
  mutate(async () => {
    await api.createCategory(data);
    await loadCategories();
  });

export const updateCategory = (id: number, data: { name: string; icon: string; color: string }) =>
  mutate(async () => {
    await api.updateCategory(id, data);
    await Promise.all([loadCategories(), loadStats()]);
  });

export const deleteCategory = (id: number, moveTo?: number) =>
  mutate(async () => {
    await api.deleteCategory(id, moveTo);
    await loadCategories();
    await refresh();
  });

export const updateProject = (id: number, name: string) =>
  mutate(async () => {
    await api.updateProject(id, name);
    await loadProjects();
  });

export const deleteProject = (id: number) =>
  mutate(async () => {
    await api.deleteProject(id);
    await Promise.all([loadProjects(), loadStats()]);
  });

export const renameLedger = (id: number, name: string) =>
  mutate(async () => {
    await api.updateLedger(id, name);
    await loadLedgers();
  });

export const deleteLedger = (id: number, force: boolean) =>
  mutate(async () => {
    await api.deleteLedger(id, force);
    const wasCurrent = id === state.currentLedgerId;
    await loadLedgers();
    if (wasCurrent) {
      clearLedgerData();
      await reloadLedgerData();
    }
  });

export const addRecurringTask = (data: RecurringTaskInput) =>
  mutate(async () => {
    await api.createRecurringTask({ ...data, ledger_id: ledgerId() } as RecurringTaskInput);
    await loadRecurringTasks();
  });

export const updateRecurringTask = (id: number, data: RecurringTaskInput) =>
  mutate(async () => {
    await api.updateRecurringTask(id, data);
    await loadRecurringTasks();
  });

export const deleteRecurringTask = (id: number) =>
  mutate(async () => {
    await api.deleteRecurringTask(id);
    await loadRecurringTasks();
  });

export const bank = { syncing: false };

export const loadBankPending = () => mutate(() => forLedger(api.bankPending, (v) => (state.bankPending = v)));

export async function syncBank(): Promise<boolean> {
  bank.syncing = true;
  render();
  const ok = await mutate(() => forLedger(api.bankSync, (v) => (state.bankPending = v.pending)));
  bank.syncing = false;
  render();
  return ok;
}

export const confirmBankOperation = (id: number, category_id: number) =>
  mutate(async () => {
    await api.confirmBankOperation(id, { category_id });
    state.bankPending = state.bankPending.filter((o) => o.id !== id);
    await refresh();
  });

export const skipBankOperation = (id: number) =>
  mutate(async () => {
    await api.skipBankOperation(id);
    state.bankPending = state.bankPending.filter((o) => o.id !== id);
  });

export const updateMemory = (summary: string) =>
  mutate(async () => {
    await api.updateMemory(ledgerId(), summary);
    await loadMemory();
  });

export const clearMemory = () =>
  mutate(async () => {
    await api.clearMemory(ledgerId());
    state.ledgerMemory = '';
  });

export const clearChatHistory = () =>
  mutate(async () => {
    await api.clearChat(ledgerId());
    state.chatMessages = [];
    state.hasMoreChat = false;
  });

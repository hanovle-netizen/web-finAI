// Вход, разделы, категории и выбранный месяц. Логика повторяет mobile/lib/state/app_state.dart.
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { ApiCancelled, ApiError, api, getToken, setToken } from '../api';
import { periodOf } from '../format';
import type { Category, Ledger, TxType } from '../types';
import { useChatStore } from './chat';
import { useFinanceStore } from './finance';
import { useNotesStore } from './notes';
import { useUiStore } from './ui';

const LEDGER_KEY = 'current_ledger_id';

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const useSessionStore = defineStore('session', () => {
  const initialized = ref(false);
  const authenticated = ref(false);
  const authError = ref<string | null>(null);
  const initError = ref<string | null>(null);
  const loading = ref(false);
  const dataError = ref<string | null>(null);
  const lastFailure = ref<string | null>(null);
  const ledgers = ref<Ledger[]>([]);
  const currentLedgerId = ref<number | null>(Number(localStorage.getItem(LEDGER_KEY)) || null);
  const categories = ref<Category[]>([]);
  const period = ref(periodOf(new Date()));

  const currentLedger = computed(() => ledgers.value.find((l) => l.id === currentLedgerId.value));
  const categoryById = (id: number | null): Category | undefined => categories.value.find((c) => c.id === id);

  /** Любое изменение идёт через эту обёртку: ошибка всегда становится видимой. */
  async function mutate(action: () => Promise<unknown>, surface = true): Promise<boolean> {
    try {
      await action();
      lastFailure.value = null;
      return true;
    } catch (e) {
      if (e instanceof ApiCancelled) return false;
      if (e instanceof ApiError && e.status === 401) {
        logout();
        return false;
      }
      lastFailure.value = messageOf(e);
      if (surface) useUiStore().snackbar(lastFailure.value, true);
      return false;
    }
  }

  /** Загрузка только для открытого сейчас раздела и месяца: опоздавший ответ отбрасывается. */
  async function forLedger<T>(load: (ledgerId: number) => Promise<T>, store: (value: T) => void): Promise<void> {
    const ledgerId = currentLedgerId.value;
    if (ledgerId === null) return;
    const at = period.value;
    const value = await load(ledgerId);
    if (currentLedgerId.value !== ledgerId || period.value !== at) return;
    store(value);
  }

  function ledgerId(): number {
    if (currentLedgerId.value === null) throw new Error('Раздел не выбран');
    return currentLedgerId.value;
  }

  function setLedger(id: number | null): void {
    currentLedgerId.value = id;
    if (id === null) localStorage.removeItem(LEDGER_KEY);
    else localStorage.setItem(LEDGER_KEY, String(id));
  }

  function clearLedgerData(): void {
    useChatStore().reset();
    useFinanceStore().reset();
    useNotesStore().reset();
  }

  async function loadLedgers(): Promise<void> {
    ledgers.value = await api.ledgers();
    const first = ledgers.value.find((l) => l.is_default) ?? ledgers.value[0];
    if (first && !ledgers.value.some((l) => l.id === currentLedgerId.value)) setLedger(first.id);
  }

  async function loadCategories(): Promise<void> {
    categories.value = await api.categories();
  }

  async function loadLedgerScoped(): Promise<void> {
    const finance = useFinanceStore();
    const notes = useNotesStore();
    const chat = useChatStore();
    dataError.value = null;
    try {
      await Promise.all([
        finance.loadStats(), finance.loadTransactions(), finance.loadBudgets(), finance.loadRecurringPlans(),
        finance.loadProjects(), notes.loadNotes(), notes.loadRecurringTasks(), chat.load(), chat.loadMemory(),
      ]);
    } catch (e) {
      dataError.value = messageOf(e);
      throw e;
    }
  }

  const reloadLedgerData = () => loadLedgerScoped().catch(() => undefined);

  async function loadAll(): Promise<void> {
    await loadLedgers();
    await Promise.all([loadCategories(), loadLedgerScoped()]);
  }

  async function init(): Promise<void> {
    initError.value = null;
    if (getToken()) {
      try {
        await loadAll();
        authenticated.value = true;
      } catch (e) {
        // 401 — сессия кончилась. Всё остальное — нет связи: токен сохраняем.
        if (e instanceof ApiError && e.status === 401) setToken(null);
        else initError.value = messageOf(e);
      }
    }
    initialized.value = true;
  }

  async function signIn(username: string, password: string, register: boolean): Promise<void> {
    authError.value = null;
    loading.value = true;
    try {
      const { access_token } = await (register ? api.register : api.login)(username, password);
      setToken(access_token);
      await loadAll();
      authenticated.value = true;
      initError.value = null;
    } catch (e) {
      authError.value = messageOf(e);
    } finally {
      loading.value = false;
    }
  }

  function logout(): void {
    setToken(null);
    setLedger(null);
    clearLedgerData();
    authenticated.value = false;
    ledgers.value = [];
    categories.value = [];
    initError.value = null;
    dataError.value = null;
    useUiStore().closeAll();
  }

  async function switchLedger(id: number): Promise<void> {
    if (id === currentLedgerId.value) return;
    setLedger(id);
    clearLedgerData();
    await reloadLedgerData();
  }

  async function setPeriod(next: string): Promise<void> {
    if (next === period.value) return;
    period.value = next;
    const finance = useFinanceStore();
    await mutate(() =>
      Promise.all([finance.loadStats(), finance.loadTransactions(), finance.loadBudgets(), useNotesStore().loadNotes()]));
  }

  const refresh = () => {
    const finance = useFinanceStore();
    return mutate(() =>
      Promise.all([
        finance.loadStats(), finance.loadTransactions(), finance.loadBudgets(), finance.loadRecurringPlans(),
        finance.loadProjects(), useNotesStore().loadNotes(),
      ]));
  };

  async function createLedger(name: string, kind: string): Promise<void> {
    let created: Ledger | undefined;
    const ok = await mutate(async () => {
      created = await api.createLedger(name, kind);
      await loadLedgers();
    });
    if (ok && created) await switchLedger(created.id);
  }

  const renameLedger = (id: number, name: string) =>
    mutate(async () => {
      await api.updateLedger(id, name);
      await loadLedgers();
    });

  const deleteLedger = (id: number, force: boolean) =>
    mutate(async () => {
      await api.deleteLedger(id, force);
      const wasCurrent = id === currentLedgerId.value;
      await loadLedgers();
      if (wasCurrent) {
        clearLedgerData();
        await reloadLedgerData();
      }
    });

  const createCategory = (data: { name: string; type: TxType; icon: string; color: string }) =>
    mutate(async () => {
      await api.createCategory(data);
      await loadCategories();
    });

  const updateCategory = (id: number, data: { name: string; icon: string; color: string }) =>
    mutate(async () => {
      await api.updateCategory(id, data);
      await Promise.all([loadCategories(), useFinanceStore().loadStats()]);
    });

  const deleteCategory = (id: number, moveTo?: number) =>
    mutate(async () => {
      await api.deleteCategory(id, moveTo);
      await loadCategories();
      await refresh();
    });

  const changePassword = (current: string, next: string) => mutate(() => api.changePassword(current, next), false);

  return {
    initialized, authenticated, authError, initError, loading, dataError, lastFailure,
    ledgers, currentLedgerId, categories, period, currentLedger, categoryById,
    mutate, forLedger, ledgerId, loadLedgers, loadCategories, reloadLedgerData, init, signIn, logout,
    switchLedger, setPeriod, refresh, createLedger, renameLedger, deleteLedger,
    createCategory, updateCategory, deleteCategory, changePassword,
  };
});

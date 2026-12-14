// Деньги открытого раздела: операции, бюджет, регулярные платежи, проекты, статистика, банк.
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api, type TransactionInput } from '../api';
import { daysInMonth, fromIso, toIso } from '../format';
import type {
  BankOperation, Budget, BudgetHoles, Project, RecurringPlan, SpendingComparison, Summary, TimeseriesPoint, Transaction,
} from '../types';
import { useSessionStore } from './session';

export type PlanInput = { category_id: number; amount: number; day_of_month: number; description?: string };

export const useFinanceStore = defineStore('finance', () => {
  const session = () => useSessionStore();

  const projects = ref<Project[]>([]);
  const transactions = ref<Transaction[]>([]);
  const budgets = ref<Budget[]>([]);
  const recurringPlans = ref<RecurringPlan[]>([]);
  const summary = ref<Summary | null>(null);
  const timeseries = ref<TimeseriesPoint[]>([]);
  const spendingComparison = ref<SpendingComparison | null>(null);
  const budgetHoles = ref<BudgetHoles | null>(null);
  const bankPending = ref<BankOperation[]>([]);
  const bankSyncing = ref(false);

  function reset(): void {
    projects.value = [];
    transactions.value = [];
    budgets.value = [];
    recurringPlans.value = [];
    summary.value = null;
    timeseries.value = [];
    spendingComparison.value = null;
    budgetHoles.value = null;
    bankPending.value = [];
    bankSyncing.value = false;
  }

  const loadProjects = () => session().forLedger(api.projects, (v) => (projects.value = v));
  const loadRecurringPlans = () => session().forLedger(api.recurringPlans, (v) => (recurringPlans.value = v));
  const loadBudgets = () =>
    session().forLedger((id) => api.budgets(id, session().period), (v) => (budgets.value = v));

  const loadTransactions = () => {
    const period = session().period;
    const first = fromIso(`${period}-01`);
    const date_from = toIso(first);
    const date_to = `${period}-${daysInMonth(first)}`;
    return session().forLedger(
      (ledger_id) => api.transactions({ ledger_id, date_from, date_to }),
      (v) => (transactions.value = v),
    );
  };

  const loadStats = () => {
    const period = session().period;
    return session().forLedger(
      (id) =>
        Promise.all([
          api.summary(id, period),
          api.timeseries(id, period),
          api.budgetHoles(id, period),
          // Второстепенный график не должен ронять весь дашборд.
          api.spendingComparison(id, period).catch(() => null),
        ]),
      ([s, t, holes, comparison]) => {
        summary.value = s;
        timeseries.value = t;
        budgetHoles.value = holes;
        spendingComparison.value = comparison;
      },
    );
  };

  const createProject = (name: string) =>
    session().mutate(async () => {
      await api.createProject(session().ledgerId(), name);
      await loadProjects();
    });

  const updateProject = (id: number, name: string) =>
    session().mutate(async () => {
      await api.updateProject(id, name);
      await loadProjects();
    });

  const deleteProject = (id: number) =>
    session().mutate(async () => {
      await api.deleteProject(id);
      await Promise.all([loadProjects(), loadStats()]);
    });

  const addTransaction = (data: Omit<TransactionInput, 'ledger_id'>, surface = true) =>
    session().mutate(async () => {
      await api.createTransaction({ ...data, ledger_id: session().ledgerId() });
      await session().refresh();
    }, surface);

  const updateTransaction = (id: number, data: Partial<TransactionInput>) =>
    session().mutate(async () => {
      await api.updateTransaction(id, data);
      await session().refresh();
    }, false);

  const deleteTransaction = (id: number) =>
    session().mutate(async () => {
      await api.deleteTransaction(id);
      await session().refresh();
    }, false);

  async function findTransaction(id: number): Promise<Transaction | null> {
    const local = transactions.value.find((t) => t.id === id);
    return local ?? api.transaction(id).catch(() => null);
  }

  const upsertBudget = (category_id: number, planned_amount: number) =>
    session().mutate(async () => {
      await api.upsertBudget({ ledger_id: session().ledgerId(), category_id, period: session().period, planned_amount });
      await Promise.all([loadBudgets(), loadStats()]);
    });

  const deleteBudget = (id: number) =>
    session().mutate(async () => {
      await api.deleteBudget(id);
      await Promise.all([loadBudgets(), loadStats()]);
    });

  const afterPlanChange = () => Promise.all([loadRecurringPlans(), loadStats()]);

  const upsertRecurringPlan = (data: PlanInput) =>
    session().mutate(async () => {
      await api.upsertRecurringPlan({ ...data, ledger_id: session().ledgerId() });
      await afterPlanChange();
    });

  const updateRecurringPlan = (id: number, data: Parameters<typeof api.updateRecurringPlan>[1], surface = true) =>
    session().mutate(async () => {
      await api.updateRecurringPlan(id, data);
      await afterPlanChange();
    }, surface);

  const deleteRecurringPlan = (id: number) =>
    session().mutate(async () => {
      await api.deleteRecurringPlan(id);
      await afterPlanChange();
    });

  const loadBankPending = () =>
    session().mutate(() => session().forLedger(api.bankPending, (v) => (bankPending.value = v)));

  async function syncBank(): Promise<boolean> {
    bankSyncing.value = true;
    const ok = await session().mutate(() => session().forLedger(api.bankSync, (v) => (bankPending.value = v.pending)));
    bankSyncing.value = false;
    return ok;
  }

  const dropBankOperation = (id: number) => (bankPending.value = bankPending.value.filter((o) => o.id !== id));

  const confirmBankOperation = (id: number, category_id: number) =>
    session().mutate(async () => {
      await api.confirmBankOperation(id, { category_id });
      dropBankOperation(id);
      await session().refresh();
    });

  const skipBankOperation = (id: number) =>
    session().mutate(async () => {
      await api.skipBankOperation(id);
      dropBankOperation(id);
    });

  return {
    projects, transactions, budgets, recurringPlans, summary, timeseries, spendingComparison, budgetHoles,
    bankPending, bankSyncing, reset, loadProjects, loadRecurringPlans, loadBudgets, loadTransactions, loadStats,
    createProject, updateProject, deleteProject, addTransaction, updateTransaction, deleteTransaction,
    findTransaction, upsertBudget, deleteBudget, upsertRecurringPlan, updateRecurringPlan, deleteRecurringPlan,
    loadBankPending, syncBank, confirmBankOperation, skipBankOperation,
  };
});

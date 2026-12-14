import { DOMWrapper, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { expect, vi } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import App from '../src/App.vue';
import { api, setToken } from '../src/api';
import { createAppRouter } from '../src/router';
import { useSessionStore } from '../src/stores/session';
import * as f from './fixtures';

type Api = typeof api;

/** Сервер-заглушка: у каждого метода API есть ответ по умолчанию, тест меняет нужные. */
export function stubApi() {
  const defaults: { [K in keyof Api]: unknown } = {
    register: { access_token: 't' }, login: { access_token: 't' }, changePassword: {},
    ledgers: [f.ledger(), f.business()], ledgerContents: { transactions: 2, notes: 0, budgets: 1, recurring_plans: 0, recurring_tasks: 0, projects: 0, chat_messages: 3 },
    createLedger: f.ledger({ id: 3, name: 'Дача', is_default: false }), updateLedger: f.ledger(), deleteLedger: undefined,
    projects: [f.project()], createProject: f.project(), updateProject: f.project(), deleteProject: undefined,
    categories: f.categories(), createCategory: f.category(), updateCategory: f.category(),
    categoryUsage: { transactions: 0, budgets: 0, recurring_plans: 0 }, deleteCategory: undefined,
    transactions: [f.tx(), f.tx({ id: 11, type: 'income', amount: 80000, category_id: 3, date: '2026-12-10', description: 'аванс' })],
    transaction: f.tx(), createTransaction: f.tx(), updateTransaction: f.tx(), deleteTransaction: undefined,
    exportCsv: 'Дата,Сумма\n2026-12-14,540\n',
    budgets: [f.budget()], upsertBudget: f.budget(), deleteBudget: undefined,
    recurringPlans: [f.plan()], upsertRecurringPlan: f.plan(), updateRecurringPlan: f.plan(), deleteRecurringPlan: undefined,
    notes: [f.note(), f.note({ id: 21, text: 'Сдать отчёт', is_task: true, priority: 'high', time: '10:00:00' }), f.note({ id: 22, date: null, text: 'Идея' }), f.note({ id: 23, text: 'Оплатить свет', is_task: true, status: 'done' })],
    createNote: f.note(), updateNote: f.note(), deleteNote: undefined,
    recurringTasks: [f.rule()], createRecurringTask: f.rule(), updateRecurringTask: f.rule(), deleteRecurringTask: undefined,
    materializeRecurringTask: f.note(),
    summary: f.summary(), timeseries: [{ date: '2026-12-01', income: 0, expense: 0, balance: 0 }, { date: '2026-12-14', income: 80000, expense: 25000, balance: 55000 }],
    spendingComparison: f.comparison(), budgetHoles: f.holes(),
    chat: { reply: 'Записал', actions: [], message_id: 31 }, chatHistory: [], clearChat: undefined,
    decideAction: f.chatItem(), chatImage: new Blob(['x'], { type: 'image/jpeg' }),
    memory: { summary: 'любит кофе', updated_at: '' }, updateMemory: {}, clearMemory: undefined,
    bankSync: { fetched: 1, added: 1, pending: [f.bankOp()] }, bankPending: [], confirmBankOperation: f.bankOp(), skipBankOperation: f.bankOp(),
  };
  const spies = {} as { [K in keyof Api]: ReturnType<typeof vi.fn> };
  for (const name of Object.keys(defaults) as (keyof Api)[]) {
    spies[name] = vi.spyOn(api, name as 'ledgers').mockImplementation((async () => (defaults[name] instanceof Blob ? defaults[name] : structuredClone(defaults[name]))) as never) as never;
  }
  return spies;
}

export async function settle(times = 3): Promise<void> {
  for (let i = 0; i < times; i++) await flushPromises();
}

/** Сторы с уже выполненным входом, без интерфейса. */
export async function signedIn() {
  setActivePinia(createPinia());
  setToken('t');
  const session = useSessionStore();
  await session.init();
  return session;
}

/** Всё приложение на заглушке сервера. */
export async function mountApp(path = '/dashboard', { authenticated = true, wait = true } = {}) {
  if (authenticated) setToken('t');
  const pinia = createPinia();
  setActivePinia(pinia);
  const router = createAppRouter(createMemoryHistory());
  await router.push(path);
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const wrapper = mount(App, { attachTo: root, global: { plugins: [pinia, router] } });
  const started = useSessionStore().init();
  if (wait) await started;
  await settle();
  return { wrapper, router, pinia };
}

export const body = () => new DOMWrapper(document.body);
export const text = () => document.body.textContent ?? '';

/** Верхний слой (диалог, шторка) или вся страница. */
export function top(): DOMWrapper<Element> {
  const layer = [...document.querySelectorAll('.layer')].at(-1);
  return new DOMWrapper(layer ?? document.body);
}

export function find(selector: string, label = '', scope: DOMWrapper<Element> = top()): DOMWrapper<Element> {
  const all = scope.findAll(selector);
  const found =
    all.find((e) => e.text() === label || e.attributes('aria-label') === label) ?? all.find((e) => e.text().includes(label));
  expect(found, `нет элемента ${selector} «${label}»`).toBeTruthy();
  return found!;
}

export async function click(selector: string, label = '', scope?: DOMWrapper<Element>): Promise<void> {
  await find(selector, label, scope).trigger('click');
  await settle();
}

export async function fill(label: string, value: string): Promise<void> {
  const field = top().findAll('.field').find((e) => e.find('.field-label').text() === label);
  expect(field, `нет поля «${label}»`).toBeTruthy();
  await field!.find('input, textarea').setValue(value);
}

export const subpage = () => new DOMWrapper(document.querySelector('.subpage')!);
export const pane = () => new DOMWrapper(document.querySelector('.pane.active')!);
export const layerCount = () => document.querySelectorAll('.layer').length;

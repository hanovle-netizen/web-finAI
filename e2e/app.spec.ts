// Сквозная проверка: действия в настоящем браузере, результат — по API сервера.
import { expect, test, type Page } from '@playwright/test';

const API = process.env.E2E_API ?? 'http://localhost:8123';
const PASS = process.env.E2E_PASS ?? 'demo-pass-2026';

test.describe.configure({ mode: 'serial' });

let page: Page;
let home = 0;
const errors: string[] = [];

/** Что на самом деле лежит на сервере. */
async function get<T = any>(path: string): Promise<T> {
  const token = await page.evaluate(() => localStorage.getItem('access_token'));
  const response = await page.request.get(API + path, { headers: { Authorization: `Bearer ${token}` } });
  return response.json();
}
const txs = () => get<any[]>(`/transactions?ledger_id=${home}`);
const layer = () => page.locator('.layer').last();
const pane = () => page.locator('.pane.active');
const sub = () => page.locator('.subpage');
const tab = (name: string) => page.locator(`.nav a[aria-label="${name}"]`).click();
const button = (name: string) => layer().getByRole('button', { name }).click();
const field = (label: string) => layer().locator('.field', { hasText: label }).locator('input, textarea');
async function open(hash: string): Promise<void> {
  await page.evaluate((h) => (location.hash = h), `#/${hash}`);
  await expect(sub().or(pane()).first()).toBeVisible();
}

test.beforeAll(async ({ browser }, info) => {
  page = await browser.newPage(info.project.use);
  page.on('console', (m) => {
    // 401 на неверный пароль — ожидаемая строка.
    if (m.type() === 'error' && !m.text().includes('status of 401')) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('./');
});

test.afterAll(async () => {
  await page.close();
});

test('вход: неверный пароль и успешный', async () => {
  await page.getByLabel('Логин').fill('demo');
  await page.getByLabel('Пароль').fill('wrong-password');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('.auth .error-text')).toBeVisible();
  await page.getByLabel('Пароль').fill(PASS);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(pane()).toContainText('Баланс за месяц');
  home = (await get<any[]>('/ledgers')).find((l) => l.is_default).id;
});

test('операция: добавить, изменить, удалить', async () => {
  await pane().locator('.fab').click();
  await field('Сумма').fill('123');
  await field('Комментарий').fill('e2e-проверка');
  await layer().locator('.picker-body', { hasText: 'Категория' }).click();
  await button('Транспорт');
  await button('Сохранить');
  await expect(page.locator('.layer')).toHaveCount(0);
  const mine = async () => (await txs()).find((t) => t.description === 'e2e-проверка');
  expect((await mine())?.amount).toBe(123);

  await tab('Календарь');
  await pane().locator('.list-card', { hasText: 'e2e-проверка' }).click();
  await field('Сумма').fill('321');
  await button('Сохранить');
  await expect(page.locator('.layer')).toHaveCount(0);
  expect((await mine())?.amount).toBe(321);

  await pane().locator('.list-card', { hasText: 'e2e-проверка' }).click();
  await button('Удалить операцию');
  await layer().getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(page.locator('.layer')).toHaveCount(0);
  expect(await mine()).toBeUndefined();
});

test('задача: создать с датой и временем, отметить, удалить', async () => {
  const task = async () => (await get<any[]>(`/notes?ledger_id=${home}`)).find((n) => n.text === 'e2e-задача');
  await pane().getByRole('button', { name: 'Заметка' }).click();
  await layer().locator('.pill button', { hasText: 'Задача' }).click();
  await field('Что нужно сделать').fill('e2e-задача');
  await layer().locator('.picker-body', { hasText: 'Время' }).click();
  await button('ОК');
  await layer().locator('.chip', { hasText: 'Высокий' }).click();
  await button('Сохранить');
  await expect(page.locator('.layer')).toHaveCount(0);
  expect(await task()).toMatchObject({ priority: 'high', is_task: true, date: expect.any(String), time: expect.any(String) });

  await pane().locator('.list-card', { hasText: 'e2e-задача' }).locator('input').click();
  await expect.poll(async () => (await task())?.status).toBe('done');
  await pane().locator('.done-head').click();
  await pane().locator('.list-card', { hasText: 'e2e-задача' }).click();
  await button('Удалить задачу');
  await layer().getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect.poll(task).toBeUndefined();
});

test('дашборд: выбор месяца и итоги за квартал', async () => {
  await tab('Дашборд');
  await pane().locator('.period-label').click();
  await layer().locator('.month-cell', { hasText: 'Окт' }).click();
  await expect(pane().locator('.period-label')).toContainText('октябрь');
  await pane().getByRole('button', { name: 'Следующий месяц' }).click();
  await pane().getByRole('button', { name: 'Следующий месяц' }).click();
  await pane().locator('.segmented button', { hasText: 'Кв.' }).click();
  await expect(pane()).toContainText('Доход за квартал');
  await pane().locator('.segmented button', { hasText: '—' }).click();
});

test('бюджет и регулярный платёж', async () => {
  const period = new Date().toISOString().slice(0, 7);
  const health = (await get<any[]>('/categories')).find((c) => c.name === 'Здоровье').id;
  const budget = async () =>
    (await get<any[]>(`/budgets?ledger_id=${home}&period=${period}`)).find((b) => b.category_id === health);
  await tab('Бюджет');
  const input = pane().getByLabel('План: Здоровье');
  await input.fill('2750');
  await input.press('Enter');
  await expect.poll(async () => (await budget())?.planned_amount).toBe(2750);
  await input.fill('');
  await input.press('Enter');
  await expect.poll(budget).toBeUndefined();

  const plan = async () => (await get<any[]>(`/recurring-plans?ledger_id=${home}`)).find((p) => p.description === 'e2e-платёж');
  await pane().locator('.budget-name', { hasText: 'Подписки' }).click();
  await button('Новый регулярный платёж');
  await field('Название').fill('e2e-платёж');
  await field('Сумма').fill('99');
  await button('Добавить');
  await expect.poll(async () => (await plan())?.amount).toBe(99);
  await layer().locator('.list-card', { hasText: 'e2e-платёж' }).getByRole('button', { name: 'Удалить платёж' }).click();
  await layer().getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect.poll(async () => (await plan())?.is_active ?? false).toBe(false);
  await page.keyboard.press('Escape');
});

test('разделы: у бизнеса есть банк и свои проекты', async () => {
  await pane().locator('.ledger-switcher').click();
  await layer().locator('.menu-item', { hasText: 'ИП' }).click();
  await tab('Настройки');
  await expect(pane()).toContainText('Синхронизация с банком');
  await tab('Дашборд');
  await expect(pane()).toContainText('Дом на сутки');
  await pane().locator('.ledger-switcher').click();
  await layer().locator('.menu-item', { hasText: 'Личное' }).click();
});

test('история: поиск и кнопка «Назад»', async () => {
  await open('history');
  const rows = sub().locator('.list-card');
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  await sub().locator('.search input').fill('Такси');
  await expect.poll(() => rows.count()).toBeLessThan(total);
  expect(await rows.count()).toBeGreaterThan(0);
  await sub().getByRole('button', { name: 'Назад' }).click();
  await expect(sub()).toHaveCount(0);
});

test('категории: создать и удалить', async () => {
  const category = async () => (await get<any[]>('/categories')).find((c) => c.name === 'e2e-категория');
  await open('categories');
  await sub().locator('.fab').click();
  await field('Название').fill('e2e-категория');
  await button('Создать');
  await expect.poll(category).toBeDefined();
  await sub().locator('.list-tile', { hasText: 'e2e-категория' }).click();
  await button('Удалить категорию');
  await layer().getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect.poll(category).toBeUndefined();
});

test('проекты: создать, переименовать, убрать', async () => {
  const project = async (name: string) => (await get<any[]>(`/projects?ledger_id=${home}`)).find((p) => p.name === name);
  await open('projects');
  await sub().locator('.fab').click();
  await field('Название').fill('e2e-проект');
  await button('Создать');
  await expect.poll(() => project('e2e-проект')).toBeDefined();
  await sub().locator('.list-tile', { hasText: 'e2e-проект' }).getByRole('button', { name: 'Переименовать' }).click();
  await field('Название').fill('e2e-проект-2');
  await button('Сохранить');
  await expect.poll(() => project('e2e-проект-2')).toBeDefined();
  await sub().locator('.list-tile', { hasText: 'e2e-проект-2' }).getByRole('button', { name: 'Убрать проект' }).click();
  await button('Убрать');
  await expect.poll(async () => (await project('e2e-проект-2'))?.is_active ?? false).toBe(false);
});

test('повторяющиеся задачи: создать и удалить', async () => {
  const rule = async () =>
    (await get<any[]>(`/recurring-tasks?ledger_id=${home}`)).find((r) => r.text === 'e2e-повтор' && r.is_active);
  await open('recurring');
  await sub().locator('.fab').click();
  await field('Что нужно делать').fill('e2e-повтор');
  await layer().locator('.chip', { hasText: 'Раз в неделю' }).click();
  await layer().locator('.chip', { hasText: 'Пт' }).click();
  await button('Добавить');
  await expect.poll(async () => (await rule())?.recur_day).toBe(5);
  await sub().locator('.list-tile', { hasText: 'e2e-повтор' }).getByRole('button', { name: 'Удалить' }).click();
  await layer().getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect.poll(rule).toBeUndefined();
});

test('заметки, доска, разделы, память, экспорт, банк', async () => {
  await open('ledgers');
  await expect(sub()).toContainText('за месяц:');
  await open('notes');
  await expect(sub()).toContainText('Без даты');
  await open('board');
  await expect(sub().locator('.board-column')).toHaveCount(2);
  await sub().getByRole('button', { name: 'Показать выполненные' }).click();
  await expect(sub().locator('.board-column')).toHaveCount(3);

  const memory = async () => (await get<any>(`/ledgers/${home}/memory`)).summary as string;
  await open('memory');
  const area = sub().locator('.memory');
  await area.fill(`${await area.inputValue()} e2e`);
  await sub().getByRole('button', { name: 'Сохранить' }).click();
  await expect.poll(memory).toContain('e2e');

  await open('export');
  await sub().getByRole('button', { name: 'Выгрузить CSV' }).click();
  await expect(sub().locator('.csv')).toContainText('Дата,');
  await open('bank');
  await expect(sub()).toContainText('Нет операций на разбор');
});

test('настройки: тема и проверка пароля', async () => {
  await open('dashboard');
  await tab('Настройки');
  await pane().locator('.segmented button', { hasText: 'Тёмная' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await pane().locator('.segmented button', { hasText: 'Системная' }).click();
  await pane().locator('.list-tile', { hasText: 'Сменить пароль' }).click();
  await field('Текущий пароль').fill(PASS);
  await field('Новый пароль').fill('123');
  await button('Сохранить');
  await expect(layer()).toContainText('не короче 8 символов');
  await page.keyboard.press('Escape');
});

test('ассистент: записывает, отменяет и меняет с подтверждения', async () => {
  test.skip(!process.env.E2E_AI, 'нужен сервер с ключом ИИ: E2E_AI=1');
  test.setTimeout(400_000);
  const history = () => get<any[]>(`/ai/history?ledger_id=${home}&limit=50`);
  const say = async (message: string) => {
    const before = (await history()).length;
    await pane().locator('.composer-input').fill(message);
    await pane().locator('.composer-input').press('Enter');
    await expect.poll(async () => (await history()).length, { timeout: 150_000 }).toBeGreaterThan(before);
    await expect(pane().locator('.thinking')).toHaveCount(0, { timeout: 150_000 });
  };
  const added = async () => (await txs()).find((t) => t.amount === 217);
  await tab('ИИ-чат');
  await say('такси 217');
  await expect.poll(added).toBeDefined();
  await pane().locator('.action-cancel').last().click();
  await button('Отменить');
  await expect.poll(added).toBeUndefined();
  await expect.poll(async () => (await history()).some((m) => m.actions.some((a: any) => a.cancelled))).toBe(true);

  const period = new Date().toISOString().slice(0, 7);
  const health = (await get<any[]>('/categories')).find((c) => c.name === 'Здоровье').id;
  await say('поставь план на здоровье 3100');
  const pending = pane().locator('.pending-action');
  if (await pending.count()) await pending.getByRole('button', { name: 'Подтвердить' }).click();
  await expect.poll(async () =>
    (await get<any[]>(`/budgets?ledger_id=${home}&period=${period}`)).find((b) => b.category_id === health)?.planned_amount,
  ).toBe(3100);
});

test('выход и чистая консоль', async () => {
  await tab('Настройки');
  await pane().locator('.list-tile', { hasText: 'Выйти из аккаунта' }).click();
  await button('Выйти');
  await expect(page.locator('.auth')).toContainText('Войди в свой аккаунт');
  expect(errors).toEqual([]);
});

import { describe, expect, it, vi } from 'vitest';
import { ApiCancelled, ApiError, api, BASE_URL, getToken, setToken } from '../src/api';

const reply = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), { status });

function stubFetch(body: unknown = {}, status = 200) {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => reply(body, status));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('клиент API', () => {
  it('токен хранится и убирается', () => {
    setToken('abc');
    expect(getToken()).toBe('abc');
    setToken(null);
    expect(getToken()).toBeNull();
  });

  it('передаёт токен, параметры и пропускает пустые', async () => {
    const fetch = stubFetch([]);
    setToken('abc');
    await api.notes(1, undefined, '2026-12-31');
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE_URL}/notes?ledger_id=1&date_to=2026-12-31`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc');
  });

  it('вход уходит формой, остальное — JSON', async () => {
    const fetch = stubFetch({ access_token: 't' });
    await api.login('demo', 'secret');
    await api.register('demo', 'secret');
    expect(fetch.mock.calls[0]![1].body).toBeInstanceOf(URLSearchParams);
    expect(fetch.mock.calls[1]![1].body).toBe('{"username":"demo","password":"secret"}');
  });

  it('ошибка сервера несёт код и текст', async () => {
    stubFetch({ code: 'LEDGER_NOT_FOUND', detail: 'Раздел не найден' }, 404);
    const error = await api.projects(9).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: 'LEDGER_NOT_FOUND', message: 'Раздел не найден' });
  });

  it('нестроковый detail и ответ не в JSON', async () => {
    stubFetch({ detail: [{ loc: 'x' }] }, 422);
    await expect(api.ledgers()).rejects.toThrow('[{"loc":"x"}]');
    stubFetch('<html>', 502);
    await expect(api.ledgers()).rejects.toThrow('Ошибка сервера (502)');
  });

  it('нет сети и отмена различаются', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await expect(api.ledgers()).rejects.toMatchObject({ status: 0 });
    const controller = new AbortController();
    controller.abort();
    await expect(api.chat(1, 'привет', [], controller.signal)).rejects.toBeInstanceOf(ApiCancelled);
  });

  it('204 и двоичные ответы', async () => {
    stubFetch(null, 204);
    await expect(api.deleteNote(1)).resolves.toBeUndefined();
    await expect(api.confirmBankOperation(1, { category_id: 1 })).resolves.toBeUndefined();
    stubFetch('a,b');
    await expect(api.exportCsv({ ledger_id: 1 })).resolves.toBe('a,b');
    await expect(api.chatImage('/ai/images/1')).resolves.toBeTruthy();
  });

  it('каждый метод обращается к своему адресу', async () => {
    const fetch = stubFetch({});
    const signal = new AbortController().signal;
    const calls: [Promise<unknown>, string, string][] = [
      [api.changePassword('a', 'b'), 'POST', '/auth/change-password'],
      [api.ledgerContents(1), 'GET', '/ledgers/1/contents'],
      [api.createLedger('a', 'b'), 'POST', '/ledgers'],
      [api.updateLedger(1, 'a'), 'PUT', '/ledgers/1'],
      [api.deleteLedger(1, true), 'DELETE', '/ledgers/1?force=true'],
      [api.deleteLedger(1), 'DELETE', '/ledgers/1'],
      [api.createProject(1, 'a'), 'POST', '/projects'],
      [api.updateProject(1, 'a'), 'PUT', '/projects/1'],
      [api.deleteProject(1), 'DELETE', '/projects/1'],
      [api.categories(), 'GET', '/categories'],
      [api.createCategory({ name: 'a', type: 'income', icon: 'i', color: 'c' }), 'POST', '/categories'],
      [api.updateCategory(1, {}), 'PUT', '/categories/1'],
      [api.categoryUsage(1), 'GET', '/categories/1/usage'],
      [api.deleteCategory(1, 2), 'DELETE', '/categories/1?move_to=2'],
      [api.transactions({ ledger_id: 1 }), 'GET', '/transactions?ledger_id=1'],
      [api.transaction(1), 'GET', '/transactions/1'],
      [api.createTransaction({ ledger_id: 1, amount: 1, type: 'income', category_id: 1 }), 'POST', '/transactions'],
      [api.updateTransaction(1, {}), 'PUT', '/transactions/1'],
      [api.deleteTransaction(1), 'DELETE', '/transactions/1'],
      [api.budgets(1, 'p'), 'GET', '/budgets?ledger_id=1&period=p'],
      [api.upsertBudget({ ledger_id: 1, category_id: 1, period: 'p', planned_amount: 1 }), 'POST', '/budgets'],
      [api.deleteBudget(1), 'DELETE', '/budgets/1'],
      [api.recurringPlans(1), 'GET', '/recurring-plans?ledger_id=1'],
      [api.upsertRecurringPlan({ ledger_id: 1, category_id: 1, amount: 1, day_of_month: 1 }), 'POST', '/recurring-plans'],
      [api.updateRecurringPlan(1, {}), 'PUT', '/recurring-plans/1'],
      [api.deleteRecurringPlan(1), 'DELETE', '/recurring-plans/1'],
      [api.createNote({}), 'POST', '/notes'],
      [api.updateNote(1, {}), 'PUT', '/notes/1'],
      [api.recurringTasks(1), 'GET', '/recurring-tasks?ledger_id=1'],
      [api.createRecurringTask({}), 'POST', '/recurring-tasks'],
      [api.updateRecurringTask(1, {}), 'PUT', '/recurring-tasks/1'],
      [api.deleteRecurringTask(1), 'DELETE', '/recurring-tasks/1'],
      [api.materializeRecurringTask(1, 'd', 'done'), 'POST', '/recurring-tasks/1/materialize'],
      [api.summary(1, 'p'), 'GET', '/stats/summary?ledger_id=1&period=p'],
      [api.timeseries(1, 'p'), 'GET', '/stats/timeseries?ledger_id=1&period=p'],
      [api.spendingComparison(1, 'p'), 'GET', '/stats/spending-comparison?ledger_id=1&period=p'],
      [api.budgetHoles(1, 'p'), 'GET', '/stats/budget-holes?ledger_id=1&period=p'],
      [api.chat(1, 'm', ['data:x'], signal), 'POST', '/ai/chat'],
      [api.chatHistory(1, 50, 3), 'GET', '/ai/history?ledger_id=1&limit=50&before_id=3'],
      [api.clearChat(1), 'DELETE', '/ai/history?ledger_id=1'],
      [api.decideAction(1, 0, true), 'POST', '/ai/history/1/actions/0/confirm'],
      [api.decideAction(1, 0, false), 'POST', '/ai/history/1/actions/0/cancel'],
      [api.memory(1), 'GET', '/ledgers/1/memory'],
      [api.updateMemory(1, 's'), 'PUT', '/ledgers/1/memory'],
      [api.clearMemory(1), 'DELETE', '/ledgers/1/memory'],
      [api.bankSync(1), 'POST', '/bank/sync?ledger_id=1'],
      [api.bankPending(1), 'GET', '/bank/pending?ledger_id=1'],
      [api.skipBankOperation(1), 'POST', '/bank/operations/1/skip'],
    ];
    await Promise.all(calls.map(([p]) => p));
    calls.forEach(([, method, path], i) => {
      expect([fetch.mock.calls[i]![1].method, fetch.mock.calls[i]![0]]).toEqual([method, BASE_URL + path]);
    });
  });
});

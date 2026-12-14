import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiCancelled, ApiError, getToken } from '../src/api';
import { useChatStore } from '../src/stores/chat';
import { useFinanceStore } from '../src/stores/finance';
import { useNotesStore } from '../src/stores/notes';
import { messageOf } from '../src/stores/session';
import { useUiStore } from '../src/stores/ui';
import type { ChatAction, ChatMessage } from '../src/types';
import * as f from './fixtures';
import { settle, signedIn, stubApi } from './helpers';

let server: ReturnType<typeof stubApi>;
beforeEach(() => (server = stubApi()));

describe('сессия', () => {
  it('после входа выбран основной раздел и всё загружено', async () => {
    const session = await signedIn();
    expect(session.authenticated).toBe(true);
    expect(session.currentLedger?.name).toBe('Личное');
    expect(session.categoryById(2)?.name).toBe('Транспорт');
    expect(useFinanceStore().summary?.balance).toBe(55000);
    expect(useNotesStore().undated).toHaveLength(1);
    expect(useChatStore().memory).toBe('любит кофе');
    expect(localStorage.getItem('current_ledger_id')).toBe('1');
  });

  it('401 при запуске забывает токен, обрыв связи — сохраняет', async () => {
    server.ledgers!.mockRejectedValue(new ApiError('нет', 401));
    let session = await signedIn();
    expect([session.authenticated, session.initError, getToken()]).toEqual([false, null, null]);
    server.ledgers!.mockRejectedValue(new ApiError('нет связи', 0));
    session = await signedIn();
    expect([session.initError, getToken()]).toEqual(['нет связи', 't']);
  });

  it('вход и регистрация; ошибка видна', async () => {
    const session = await signedIn();
    await session.signIn('demo', 'pass', true);
    expect(server.register).toHaveBeenCalledWith('demo', 'pass');
    server.login!.mockRejectedValue(new ApiError('Неверный пароль', 401));
    await session.signIn('demo', 'bad', false);
    expect(session.authError).toBe('Неверный пароль');
    expect(session.loading).toBe(false);
  });

  it('mutate: успех, отмена, 401, обычная ошибка', async () => {
    const session = await signedIn();
    const ui = useUiStore();
    expect(await session.mutate(async () => {})).toBe(true);
    expect(await session.mutate(async () => { throw new ApiCancelled(); })).toBe(false);
    expect(await session.mutate(async () => { throw new Error('тихо'); }, false)).toBe(false);
    expect(ui.notice).toBeNull();
    await session.mutate(async () => { throw new Error('громко'); });
    expect(ui.notice).toMatchObject({ text: 'громко', error: true });
    expect(session.lastFailure).toBe('громко');
    await session.mutate(async () => { throw new ApiError('сессия', 401); });
    expect(session.authenticated).toBe(false);
    expect(messageOf('строка')).toBe('строка');
  });

  it('смена раздела сбрасывает данные и грузит новые', async () => {
    const session = await signedIn();
    server.summary!.mockClear();
    await session.switchLedger(1);
    expect(server.summary).not.toHaveBeenCalled();
    await session.switchLedger(2);
    expect(server.summary).toHaveBeenCalledWith(2, '2026-12');
  });

  it('опоздавший ответ для другого месяца отбрасывается', async () => {
    const session = await signedIn();
    const finance = useFinanceStore();
    let release = (_: unknown) => {};
    server.budgets!.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const late = finance.loadBudgets();
    session.period = '2026-11';
    release([f.budget({ id: 99 })]);
    await late;
    expect(finance.budgets[0]?.id).toBe(5);
    await session.setPeriod('2026-11');
    await session.setPeriod('2026-10');
    expect(server.transactions).toHaveBeenLastCalledWith({ ledger_id: 1, date_from: '2026-10-01', date_to: '2026-10-31' });
  });

  it('ошибка загрузки раздела запоминается', async () => {
    const session = await signedIn();
    server.summary!.mockRejectedValue(new Error('сбой'));
    await session.reloadLedgerData();
    expect(session.dataError).toBe('сбой');
  });

  it('разделы и категории', async () => {
    const session = await signedIn();
    server.ledgers!.mockResolvedValue([f.ledger(), f.ledger({ id: 3, name: 'Дача', is_default: false })]);
    await session.createLedger('Дача', 'personal');
    expect(session.currentLedgerId).toBe(3);
    await session.renameLedger(3, 'Сад');
    server.ledgers!.mockResolvedValue([f.ledger()]);
    await session.deleteLedger(3, true);
    expect(session.currentLedgerId).toBe(1);
    await session.createCategory({ name: 'a', type: 'expense', icon: 'car', color: '#000' });
    await session.updateCategory(1, { name: 'b', icon: 'car', color: '#000' });
    await session.deleteCategory(2, 1);
    expect(server.deleteCategory).toHaveBeenCalledWith(2, 1);
    expect(await session.changePassword('a', 'b')).toBe(true);
  });

  it('без раздела изменения не отправляются', async () => {
    const session = await signedIn();
    session.logout();
    expect(await useFinanceStore().createProject('x')).toBe(false);
    expect(session.lastFailure).toBe('Раздел не выбран');
    await useChatStore().send('привет', []);
    expect(server.chat).not.toHaveBeenCalled();
  });
});

describe('деньги и заметки', () => {
  it('изменения уходят с открытым разделом и перечитывают данные', async () => {
    await signedIn();
    const finance = useFinanceStore();
    const notes = useNotesStore();
    await finance.addTransaction({ amount: 1, type: 'expense', category_id: 1 });
    expect(server.createTransaction).toHaveBeenCalledWith({ ledger_id: 1, amount: 1, type: 'expense', category_id: 1 });
    await finance.upsertBudget(1, 500);
    expect(server.upsertBudget).toHaveBeenCalledWith({ ledger_id: 1, category_id: 1, period: '2026-12', planned_amount: 500 });
    await finance.updateRecurringPlan(7, { is_active: false });
    await finance.updateProject(4, 'x');
    await finance.deleteProject(4);
    await finance.deleteBudget(5);
    await notes.addNote({ text: 'x' });
    await notes.deleteNote(20);
    await notes.materializeRecurringTask(8, '2026-12-14');
    await notes.addRecurringTask({ text: 'y' });
    await notes.updateRecurringTask(8, { text: 'z' });
    await notes.deleteRecurringTask(8);
    expect(server.materializeRecurringTask).toHaveBeenCalledWith(8, '2026-12-14', 'done');
    expect(server.deleteRecurringTask).toHaveBeenCalledWith(8);
  });

  it('операция берётся из памяти или с сервера', async () => {
    await signedIn();
    const finance = useFinanceStore();
    expect((await finance.findTransaction(10))?.id).toBe(10);
    expect(server.transaction).not.toHaveBeenCalled();
    server.transaction!.mockRejectedValue(new Error());
    expect(await finance.findTransaction(999)).toBeNull();
  });

  it('банк: синхронизация, добавление и пропуск', async () => {
    await signedIn();
    const finance = useFinanceStore();
    expect(await finance.syncBank()).toBe(true);
    expect(finance.bankPending).toHaveLength(1);
    await finance.confirmBankOperation(40, 1);
    expect(finance.bankPending).toHaveLength(0);
    await finance.syncBank();
    await finance.skipBankOperation(40);
    expect(finance.bankPending).toHaveLength(0);
  });
});

describe('чат', () => {
  const assistant = (actions: ChatAction[]): ChatMessage =>
    ({ key: 'srv-30', id: 30, role: 'assistant', content: 'ок', actions, images: [], isError: false });

  it('вопрос и ответ появляются в переписке', async () => {
    await signedIn();
    const chat = useChatStore();
    chat.draft.text = '  такси 200  ';
    await chat.sendDraft();
    expect(chat.messages.map((m) => [m.role, m.content])).toEqual([['user', 'такси 200'], ['assistant', 'Записал']]);
    expect(chat.draft.text).toBe('');
    await chat.sendDraft('   ');
    expect(server.chat).toHaveBeenCalledTimes(1);
  });

  it('ответ с действиями обновляет цифры, без id помечается ошибкой', async () => {
    await signedIn();
    const chat = useChatStore();
    server.chat!.mockResolvedValue({ reply: 'лимит', actions: [f.action()], message_id: null });
    server.summary!.mockClear();
    await chat.send('', ['data:x']);
    expect(chat.messages[0]?.content).toBe('📷 Фото');
    expect(chat.messages[1]?.isError).toBe(true);
    expect(server.summary).toHaveBeenCalled();
  });

  it('ошибка остаётся в переписке, отмена убирает вопрос', async () => {
    await signedIn();
    const chat = useChatStore();
    server.chat!.mockRejectedValueOnce(new Error('сбой'));
    await chat.send('раз', []);
    expect(chat.messages.at(-1)).toMatchObject({ content: 'Ошибка: сбой', isError: true });
    server.chat!.mockImplementationOnce((_l: number, _m: string, _i: string[], signal: AbortSignal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new ApiCancelled()))));
    const length = chat.messages.length;
    const pending = chat.send('два', []);
    expect(chat.sending).toBe(true);
    chat.cancel();
    await pending;
    expect(chat.messages).toHaveLength(length);
  });

  it('старые сообщения подгружаются сверху', async () => {
    const page = (from: number) => Array.from({ length: 50 }, (_, i) => f.chatItem({ id: from + i }));
    server.chatHistory!.mockResolvedValueOnce(page(100)).mockResolvedValueOnce([f.chatItem({ id: 1 })]);
    await signedIn();
    const chat = useChatStore();
    expect(chat.hasMore).toBe(true);
    await chat.loadOlder();
    expect(server.chatHistory).toHaveBeenLastCalledWith(1, 50, 100);
    expect(chat.messages[0]?.id).toBe(1);
    expect(chat.hasMore).toBe(false);
  });

  it('подтверждение принимает ответ сервера, отказ перечитывает переписку', async () => {
    await signedIn();
    const chat = useChatStore();
    const message = assistant([f.action({ pending: true })]);
    server.decideAction!.mockResolvedValueOnce(f.chatItem({ content: 'Удалено', actions: [] }));
    expect(await chat.decide(message, 0, true)).toBe(true);
    expect(message.content).toBe('Удалено');
    server.chatHistory!.mockClear();
    server.decideAction!.mockRejectedValueOnce(new ApiError('конфликт', 409));
    expect(await chat.decide(message, 0, true)).toBe(false);
    expect(server.chatHistory).toHaveBeenCalled();
    expect(await chat.decide({ ...message, id: null }, 0, true)).toBe(false);
  });

  it.each([
    [f.action(), 'deleteTransaction'],
    [f.action({ type: 'add_note', transaction_id: null, note_id: 20 }), 'deleteNote'],
    [f.action({ type: 'delete_transaction', restore_data: { amount: 1 } }), 'createTransaction'],
    [f.action({ type: 'delete_note', restore_data: { text: 'a' } }), 'createNote'],
    [f.action({ type: 'delete_recurring_plan', restore_data: { recurring_plan_id: 7 } }), 'updateRecurringPlan'],
    [f.action({ type: 'delete_recurring_task', restore_data: { recurring_task_id: 8 } }), 'updateRecurringTask'],
  ] as const)('отмена действия %#', async (action, method) => {
    await signedIn();
    const message = assistant([{ ...action }]);
    await useChatStore().undo(message, 0);
    expect(server[method]).toHaveBeenCalled();
    expect(message.actions[0]?.cancelled).toBe(true);
    expect(server.decideAction).toHaveBeenCalledWith(30, 0, false);
  });

  it('неудачная отмена не помечает действие отменённым', async () => {
    await signedIn();
    const message = assistant([f.action()]);
    server.deleteTransaction!.mockRejectedValue(new Error('не вышло'));
    await useChatStore().undo(message, 0);
    expect(message.actions[0]?.cancelled).toBe(false);
    expect(useUiStore().notice?.text).toBe('не вышло');
  });

  it('повтор отклоняет и откатывает старый ответ, вопрос не дублируется', async () => {
    server.chatHistory!.mockResolvedValue([
      f.chatItem({ id: 29, role: 'user', content: 'такси', images: ['/ai/images/1'] }),
      f.chatItem({ actions: [f.action(), f.action({ type: 'add_note', transaction_id: null, note_id: 20 }), f.action({ pending: true, type: 'x', transaction_id: null })] }),
    ]);
    await signedIn();
    const chat = useChatStore();
    server.decideAction!.mockResolvedValue(f.chatItem({ actions: [f.action(), f.action({ type: 'add_note', transaction_id: null, note_id: 20 })] }));
    await chat.retry(chat.messages[1]!);
    await settle();
    expect(server.decideAction).toHaveBeenCalledWith(30, 2, false);
    expect(server.deleteTransaction).toHaveBeenCalledWith(10);
    expect(server.deleteNote).toHaveBeenCalledWith(20);
    expect(chat.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(server.chat).toHaveBeenCalledWith(1, 'такси', [expect.stringMatching(/^data:/)], expect.anything());
  });

  it('изменение последнего вопроса возвращает его в поле ввода', async () => {
    server.chatHistory!.mockResolvedValue([f.chatItem({ id: 29, role: 'user', content: 'такси' }), f.chatItem()]);
    await signedIn();
    const chat = useChatStore();
    await chat.editLast(chat.messages[0]!);
    expect(chat.messages).toHaveLength(0);
    expect(chat.draft.text).toBe('такси');
  });

  it('память и очистка переписки', async () => {
    await signedIn();
    const chat = useChatStore();
    await chat.updateMemory('новое');
    expect(server.updateMemory).toHaveBeenCalledWith(1, 'новое');
    await chat.clearMemory();
    expect(chat.memory).toBe('');
    chat.messages = [assistant([])];
    await chat.clearHistory();
    expect(chat.messages).toHaveLength(0);
  });
});

describe('слои и уведомления', () => {
  it('слой закрывается своей функцией, уведомление само исчезает', async () => {
    vi.useFakeTimers();
    await signedIn();
    const ui = useUiStore();
    const close = ui.sheet({ render: () => null });
    expect(ui.layers).toHaveLength(1);
    close();
    expect(ui.layers).toHaveLength(0);
    const run = vi.fn();
    ui.snackbar('a', false, ['Ещё', run]);
    ui.runNoticeAction();
    expect(run).toHaveBeenCalled();
    ui.snackbar('b');
    vi.advanceTimersByTime(4000);
    expect(ui.notice).toBeNull();
  });

  it('меню раскрывается от кнопки вниз и вправо или вверх и влево', async () => {
    await signedIn();
    const ui = useUiStore();
    const app = document.createElement('div');
    app.id = 'app';
    const button = document.createElement('button');
    app.append(button);
    app.getBoundingClientRect = () => ({ left: 0, right: 400, top: 0, bottom: 800, width: 400 }) as DOMRect;
    button.getBoundingClientRect = () => ({ left: 10, right: 60, top: 50, bottom: 90 }) as DOMRect;
    ui.menu(button, { render: () => null });
    button.getBoundingClientRect = () => ({ left: 350, right: 390, top: 700, bottom: 740 }) as DOMRect;
    ui.menu(button, { render: () => null });
    expect(ui.layers.map((l) => l.style?.split(';').slice(0, 2))).toEqual([['top:90px', 'left:10px'], ['bottom:100px', 'right:10px']]);
  });

  it('тема запоминается', async () => {
    await signedIn();
    useUiStore().setThemeMode('dark');
    expect(localStorage.getItem('theme_mode')).toBe('dark');
  });
});

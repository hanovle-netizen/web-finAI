// memory_screen.dart, export_screen.dart и bank_import_screen.dart.
import { api } from '../api';
import { h, type Child } from '../dom';
import { dateRu, daysInMonth, fromIso, whole } from '../format';
import { render } from '../render';
import {
  bank, clearChatHistory, clearMemory, confirmBankOperation, currentLedger, loadBankPending, messageOf,
  skipBankOperation, state, syncBank, updateMemory,
} from '../state';
import type { BankOperation } from '../types';
import { backBar, emptyState, iconButton, page, segmented, selectField, spinner } from '../ui/common';
import { icon } from '../ui/icons';
import { confirmDialog, snackbar } from '../ui/overlay';

// ——— память ассистента ———

let draft: string | null = null;
let busy = false;

export function enterMemory(): void {
  draft = null;
  busy = false;
}

async function run(action: () => Promise<boolean>, done?: string): Promise<void> {
  busy = true;
  render();
  const ok = await action();
  busy = false;
  if (ok && done) snackbar(done);
  render();
}

async function confirmThen(title: string, text: string, action: () => Promise<boolean>, done?: string): Promise<void> {
  if (await confirmDialog({ title, text, ok: 'Очистить' })) await run(action, done);
}

export function memoryScreen(): Child {
  return page(backBar('Память ассистента'),
    h('div', { class: 'form-page' },
      h('b', null, `Раздел «${currentLedger()?.name ?? ''}»`),
      h('p', { class: 'hint flush' },
        'Раз в ~20 сообщений ассистент сам выжимает важное из чата сюда — привычки категоризации, повторяющиеся детали. Можно править или очистить вручную.'),
      h('textarea', {
        class: 'memory', rows: 6, placeholder: 'Пока пусто', 'aria-label': 'Выжимка',
        value: draft ?? state.ledgerMemory,
        oninput: (e: Event) => (draft = (e.target as HTMLTextAreaElement).value),
      }),
      h('div', { class: 'two' },
        h('button', {
          class: 'btn outlined', disabled: busy,
          onclick: () => void confirmThen('Очистить выжимку?',
            'Ассистент забудет накопленные привычки категоризации. Сама переписка останется.',
            async () => {
              const ok = await clearMemory();
              if (ok) draft = '';
              return ok;
            }),
        }, 'Очистить выжимку'),
        h('button', {
          class: 'btn filled', disabled: busy,
          onclick: () => void run(() => updateMemory((draft ?? state.ledgerMemory).trim()), 'Память сохранена'),
        }, 'Сохранить')),
      h('hr'),
      h('b', null, 'Переписка с ассистентом'),
      h('p', { class: 'hint flush' },
        `Кроме выжимки выше ассистент видит последние сообщения самого чата — очистка выжимки их не трогает. Сейчас в разделе сообщений: ${state.chatMessages.length}.`),
      h('button', {
        class: 'btn outlined wide danger-text', disabled: busy,
        onclick: () => void confirmThen('Очистить переписку?',
          'Все сообщения чата в этом разделе удалятся безвозвратно. Записанные операции, планы и заметки останутся на месте.',
          clearChatHistory, 'Переписка очищена'),
      }, icon('delete_sweep_outlined', { size: 18 }), 'Очистить переписку')));
}

// ——— экспорт ———

const csvState = { whole: false, loading: false, csv: null as string | null, error: null as string | null };

export function enterExport(): void {
  Object.assign(csvState, { whole: false, loading: false, csv: null, error: null });
}

async function loadCsv(): Promise<void> {
  const ledger_id = state.currentLedgerId;
  if (ledger_id === null) return;
  Object.assign(csvState, { loading: true, csv: null, error: null });
  render();
  const bounds = csvState.whole
    ? {}
    : { date_from: `${state.period}-01`, date_to: `${state.period}-${daysInMonth(fromIso(`${state.period}-01`))}` };
  try {
    csvState.csv = await api.exportCsv({ ledger_id, ...bounds });
  } catch (e) {
    csvState.error = messageOf(e);
  }
  csvState.loading = false;
  render();
}

export function exportScreen(): Child {
  const { csv, loading, error } = csvState;
  const copy = () =>
    navigator.clipboard.writeText(csv ?? '').then(
      () => snackbar('CSV скопирован в буфер обмена'),
      () => snackbar('Браузер не дал скопировать — выдели текст вручную', true));
  return page(backBar('Экспорт операций'),
    h('div', { class: 'form-page' },
      h('b', null, `Раздел «${currentLedger()?.name ?? ''}»`),
      segmented([{ value: false, label: state.period }, { value: true, label: 'Весь раздел' }], csvState.whole,
        (v) => { csvState.whole = v; render(); }),
      h('button', { class: 'btn filled wide', disabled: loading, onclick: () => void loadCsv() },
        loading ? spinner(16) : icon('file_download_outlined', { size: 18 }), 'Выгрузить CSV'),
      error ? h('p', { class: 'error-text' }, error) : null,
      csv === null
        ? null
        : [
            h('div', { class: 'row' },
              h('span', { class: 'grow muted' }, `Операций: ${csv.trim().split('\n').length - 1}`),
              h('button', { class: 'btn text', onclick: () => void copy() }, icon('content_copy', { size: 18 }), 'Копировать')),
            h('pre', { class: 'csv' }, csv),
          ]));
}

// ——— банк ———

const chosen = new Map<number, number>();
const working = new Set<number>();

export function enterBank(): void {
  chosen.clear();
  working.clear();
  void loadBankPending();
}

async function sync(): Promise<void> {
  const before = state.bankPending.length;
  if (!(await syncBank())) return;
  const added = state.bankPending.length - before;
  snackbar(added > 0 ? `Найдено новых операций: ${added}` : 'Новых операций нет');
}

async function decide(op: BankOperation, action: () => Promise<boolean>): Promise<void> {
  working.add(op.id);
  render();
  await action();
  working.delete(op.id);
  render();
}

function operationCard(op: BankOperation): HTMLElement {
  const categories = state.categories.filter((c) => c.type === op.type);
  const category = chosen.get(op.id) ?? categories[0]?.id ?? 0;
  const disabled = working.has(op.id);
  const income = op.type === 'income';
  return h('div', { class: 'bank-card', key: `b${op.id}` },
    h('div', { class: 'row' },
      h('b', { class: 'grow clamp' }, op.counterparty ?? op.purpose ?? 'Операция без описания'),
      h('b', { style: `color:var(--${income ? 'income' : 'expense'})` }, `${income ? '+' : '-'}${whole(op.amount)} ₽`)),
    op.purpose && op.purpose !== op.counterparty ? h('span', { class: 'sub clamp' }, op.purpose) : null,
    h('span', { class: 'sub' }, dateRu(fromIso(op.date))),
    selectField('Категория', categories.map((c) => ({ value: c.id, content: () => c.name })), category,
      (v) => { chosen.set(op.id, v); render(); }),
    h('div', { class: 'two' },
      h('button', { class: 'btn outlined', disabled, onclick: () => void decide(op, () => skipBankOperation(op.id)) }, 'Пропустить'),
      h('button', {
        class: 'btn filled', disabled: disabled || !category,
        onclick: () => void decide(op, () => confirmBankOperation(op.id, category)),
      }, disabled ? spinner(18) : 'Добавить')));
}

export function bankScreen(): Child {
  return page(
    backBar('Синхронизация с банком',
      bank.syncing ? spinner(18) : iconButton('sync_rounded', 'Синхронизировать', () => void sync())),
    state.bankPending.length
      ? h('div', { class: 'form-page' }, state.bankPending.map(operationCard))
      : emptyState(
          icon('account_balance_outlined', { size: 48 }),
          h('b', null, 'Нет операций на разбор'),
          h('p', null, 'Нажмите синхронизацию, чтобы подтянуть новые операции со счёта T-Бизнес.'),
          h('button', { class: 'btn filled', disabled: bank.syncing, onclick: () => void sync() },
            icon('sync_rounded', { size: 18 }), 'Синхронизировать')));
}

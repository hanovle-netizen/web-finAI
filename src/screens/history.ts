// history_screen.dart.
import { api } from '../api';
import { h, type Child } from '../dom';
import { dayTitle, fromIso, monthTitle, rangeTitle, toIso, whole } from '../format';
import { render } from '../render';
import { categoryById, state } from '../state';
import type { Transaction, TxType } from '../types';
import { badge, categoryGlyph } from '../ui/categories';
import { backBar, emptyState, iconButton, page, searchBox, spinner } from '../ui/common';
import { icon } from '../ui/icons';
import { snackbar } from '../ui/overlay';
import { pickDate } from '../ui/pickers';
import { transactionSheet } from '../ui/sheets';
import { listCard } from './calendar';

let categoryId: number | null = null;
let projectId: number | null = null;
let type: TxType | null = null;
let query = '';
// Свой диапазон хранится здесь, чтобы не менять месяц на дашборде, бюджете и календаре.
let range: [Date, Date] | null = null;
let ranged: Transaction[] = [];
let loading = false;
let seen: Transaction[] | null = null;

async function loadRange(): Promise<void> {
  const ledger_id = state.currentLedgerId;
  if (!range || ledger_id === null) return;
  const [from, to] = range;
  try {
    ranged = await api.transactions({ ledger_id, date_from: toIso(from), date_to: toIso(to) });
  } catch {
    snackbar('Не удалось загрузить операции за этот период', true);
  }
  loading = false;
  render();
}

function chooseRange(): void {
  pickDate(range?.[0] ?? new Date(), (from) => {
    snackbar('Теперь выбери конец периода');
    pickDate(range?.[1] ?? new Date(), (to) => {
      range = from <= to ? [from, to] : [to, from];
      ranged = [];
      loading = true;
      render();
      void loadRange();
    });
  });
}

export function enterHistory(params: URLSearchParams): void {
  categoryId = Number(params.get('category')) || null;
  projectId = Number(params.get('project')) || null;
  type = null;
  query = '';
  range = null;
}

const TYPES: [TxType | null, string, string][] = [
  [null, 'Все', 'var(--primary)'], ['expense', 'Траты', 'var(--expense)'], ['income', 'Доходы', 'var(--income)'],
];

function typePill(): HTMLElement {
  const index = TYPES.findIndex((t) => t[0] === type);
  return h('div', { class: 'pill three' },
    h('div', { class: 'pill-thumb', style: `left:calc(${index} * (100% - 8px) / 3 + 4px);background:${TYPES[index]?.[2]}` }),
    TYPES.map(([value, label]) =>
      h('button', { type: 'button', class: value === type ? 'active' : '', onclick: () => { type = value; render(); } }, label)));
}

function filterChip(label: string, selected: boolean, onclick: () => void, glyph?: string, color = 'var(--seed)'): HTMLElement {
  return h('button', { type: 'button', class: 'filter-chip', style: selected ? `background:${color};color:#fff` : '', onclick },
    glyph ? icon(glyph, { size: 16 }) : null, label);
}

export function historyScreen(): Child {
  // После правки операции состояние перечитывается — перечитываем и свой диапазон.
  if (seen !== state.transactions) {
    seen = state.transactions;
    if (range) void loadRange();
  }
  const source = range ? ranged : state.transactions;
  const q = query.trim().toLowerCase();
  const items = source
    .filter((t) =>
      (categoryId === null || t.category_id === categoryId) &&
      (projectId === null || t.project_id === projectId) &&
      (type === null || t.type === type) &&
      (!q || (t.description ?? '').toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  const days = new Map<string, Transaction[]>();
  for (const t of items) days.set(t.date, [...(days.get(t.date) ?? []), t]);

  const inUse = [...new Set(source.map((t) => t.category_id))].map(categoryById).filter((c) => c !== undefined);
  const project = state.projects.find((p) => p.id === projectId);

  const title = h('span', { class: 'two-line' },
    h('span', null, projectId === null ? 'История' : `Проект: ${project?.name ?? ''}`),
    h('small', null, range ? rangeTitle(...range) : monthTitle(state.period)));

  return page(
    backBar(title,
      range ? iconButton('close', 'Сбросить диапазон', () => { range = null; render(); }) : null,
      iconButton('date_range_outlined', 'Произвольный период', loading ? null : chooseRange)),
    h('div', { class: 'history' },
      h('div', { class: 'pad-x' },
        searchBox(query, 'Поиск по комментарию', (v) => { query = v; render(); }),
        typePill()),
      h('div', { class: 'chip-scroll' },
        filterChip('Все категории', categoryId === null, () => { categoryId = null; render(); }),
        inUse.map((c) =>
          filterChip(c.name, categoryId === c.id, () => { categoryId = c.id; render(); }, categoryGlyph(c.icon), c.color))),
      h('hr'),
      loading
        ? emptyState(spinner())
        : !items.length
          ? emptyState('Ничего не найдено')
          : [...days].map(([date, list]) => {
              const total = list.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0);
              return h('div', { class: 'day-group', key: date },
                h('div', { class: 'day-head' },
                  h('b', null, dayTitle(fromIso(date))),
                  h('b', { style: `color:var(--${total >= 0 ? 'income' : 'expense'})` }, `${total >= 0 ? '+' : ''}${whole(total)} ₽`)),
                list.map((t) => {
                  const category = categoryById(t.category_id);
                  const tone = t.type === 'income' ? 'var(--income)' : 'var(--expense)';
                  return listCard({
                    key: `tx${t.id}`,
                    leading: badge(category?.icon ?? 'money', category?.color ?? tone),
                    title: category?.name ?? 'Без категории',
                    subtitle: t.description,
                    trailing: h('b', { class: 'amount', style: `color:${tone}` }, `${t.type === 'income' ? '+' : '-'}${whole(t.amount)} ₽`),
                    onclick: () => transactionSheet({ existing: t }),
                  });
                }));
            })),
  );
}

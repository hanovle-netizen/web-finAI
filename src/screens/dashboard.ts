// dashboard_screen.dart и spending_comparison.dart.
import { api } from '../api';
import { h, type Child } from '../dom';
import { daysInMonth, fromIso, money, shiftPeriod } from '../format';
import { render } from '../render';
import { createProject, refresh, reloadLedgerData, state } from '../state';
import type { BudgetHole, CategoryStat, SpendingCategoryCompare, SpendingComparison } from '../types';
import { badge, categoryGlyph } from '../ui/categories';
import { balanceChart, comparisonChart, differenceChart, donut } from '../ui/charts';
import { addButton, appBar, field, ledgerSwitcher, page, periodSwitcher, sectionTitle, segmented, spinner, statCard } from '../ui/common';
import { icon } from '../ui/icons';
import { dialog } from '../ui/overlay';
import { transactionSheet } from '../ui/sheets';

type Range = 'none' | 'quarter' | 'year';
const wider = { range: 'none' as Range, key: '', loading: false, income: 0, expense: 0 };
let holesOpen: boolean | null = null;

const go = (hash: string) => () => {
  location.hash = hash;
};

async function loadWider(): Promise<void> {
  const ledgerId = state.currentLedgerId;
  if (ledgerId === null || wider.range === 'none') return;
  const key = `${ledgerId}:${state.period}:${wider.range}`;
  if (wider.key === key) return;
  wider.key = key;
  wider.loading = true;
  const count = wider.range === 'quarter' ? 3 : 12;
  const months = Array.from({ length: count }, (_, i) => shiftPeriod(state.period, -i));
  let totals: [number, number] = [0, 0];
  try {
    const all = await Promise.all(months.map((m) => api.summary(ledgerId, m)));
    totals = all.reduce<[number, number]>((t, s) => [t[0] + s.total_income, t[1] + s.total_expense], [0, 0]);
  } catch {
    // Вспомогательный блок: из-за него не стоит ронять дашборд.
    wider.key = '';
  }
  if (wider.key && wider.key !== key) return;
  [wider.income, wider.expense] = totals;
  wider.loading = false;
  render();
}

function widerTotals(): Child {
  if (wider.range !== 'none') queueMicrotask(() => void loadWider());
  const suffix = wider.range === 'quarter' ? 'квартал' : 'год';
  return [
    sectionTitle('За более широкий период',
      segmented<Range>(
        [{ value: 'none', label: '—' }, { value: 'quarter', label: 'Кв.' }, { value: 'year', label: 'Год' }],
        wider.range,
        (v) => { wider.range = v; wider.key = ''; render(); },
        false,
      )),
    wider.range === 'none'
      ? null
      : wider.loading
        ? h('div', { class: 'center pad' }, spinner())
        : h('div', { class: 'two gap-top' },
            statCard(`Доход за ${suffix}`, money(wider.income), 'var(--income)', 'trending_up_rounded'),
            statCard(`Расход за ${suffix}`, money(wider.expense), 'var(--expense)', 'trending_down_rounded')),
  ];
}

// Прошлый месяц по дням, накопительно. Сервер отдаёт только среднее, поэтому считаем из операций.
let previous: number[] = [];
let previousFor: SpendingComparison | null = null;

async function loadPrevious(data: SpendingComparison): Promise<void> {
  const ledger_id = state.currentLedgerId;
  if (ledger_id === null || previousFor === data) return;
  previousFor = data;
  previous = [];
  const month = shiftPeriod(data.period, -1);
  const days = daysInMonth(fromIso(`${month}-01`));
  try {
    const list = await api.transactions({ ledger_id, type: 'expense', date_from: `${month}-01`, date_to: `${month}-${days}` });
    if (previousFor !== data || !list.length) return;
    const daily = new Array<number>(days).fill(0);
    for (const t of list) {
      const i = Number(t.date.slice(8, 10)) - 1;
      daily[i] = (daily[i] ?? 0) + t.amount;
    }
    let sum = 0;
    const total = daily.map((v) => (sum += v));
    // В коротком месяце линия продолжается ровно до конца оси.
    while (total.length < data.days_in_month) total.push(sum);
    previous = total.slice(0, data.days_in_month);
    render();
  } catch {
    // Без прошлого месяца график остаётся со средним.
  }
}

function previousDelta(data: SpendingComparison): Child {
  const before = previous[data.day - 1];
  if (before === undefined) return null;
  const diff = data.spent_to_date - before;
  const tone = diff <= 0 ? 'var(--income)' : 'var(--expense)';
  const percent = before > 0 ? ` (${diff > 0 ? '+' : '−'}${Math.round((Math.abs(diff) / before) * 100)}%)` : '';
  return h('div', { class: 'previous-delta', style: `color:${tone};background:color-mix(in srgb, ${tone} 16%, transparent)` },
    h('b', null, `${diff > 0 ? '↑' : '↓'} ${money(Math.abs(diff))}${percent}`),
    h('span', null, `${diff > 0 ? 'больше' : 'меньше'}, чем в прошлом месяце к ${data.day} числу: там ${money(before)}`));
}

const legendItem = (color: string, label: string, dashed = false) =>
  h('span', null, h('i', { style: `border-top:3px ${dashed ? 'dashed' : 'solid'} ${color}` }), label);

function holesSection(holes: BudgetHole[]): Child {
  const open = holesOpen ?? holes.length <= 2;
  return h('div', { class: 'holes' },
    h('button', { class: 'plain', 'aria-expanded': String(open), onclick: () => { holesOpen = !open; render(); } },
      sectionTitle(`Дыры в бюджете · ${holes.length}`, icon('keyboard_arrow_down', { class: `rotate${open ? ' open' : ''}` }))),
    h('div', { class: `collapse${open ? ' open' : ''}` },
      h('div', null,
        holes.map((hole) => {
          const color = hole.severity === 'over_budget' ? 'var(--expense)' : '#ff9800';
          return h('div', { class: 'hole', style: `color:${color};background:color-mix(in srgb, ${color} 12%, transparent)` },
            icon(categoryGlyph(hole.icon), { size: 20 }), h('span', null, hole.message));
        }))),
  );
}

function compareGroup(title: string, items: SpendingCategoryCompare[], good: boolean): Child {
  const tone = good ? 'var(--income)' : 'var(--expense)';
  return h('div', { class: 'tonal group' },
    h('h3', null, title),
    items.map((c) =>
      h('div', { class: 'compare-row' },
        badge(c.icon, c.color),
        h('div', { class: 'grow' }, h('div', { class: 'body-large medium' }, c.category_name), h('div', { class: 'sub' }, `В среднем ${money(c.average)}`)),
        h('div', { class: 'end' },
          h('div', { class: 'body-large semibold' }, money(c.actual)),
          h('span', { class: 'delta', style: `color:${tone};background:color-mix(in srgb, ${tone} 18%, transparent)` },
            `${good ? '↓' : '↑'} ${money(Math.abs(c.diff))}`)))),
  );
}

const monthsWord = (n: number) => (n === 1 ? 'предыдущий месяц' : n < 5 ? 'предыдущих месяца' : 'предыдущих месяцев');

function comparisonCard(data: SpendingComparison): Child {
  queueMicrotask(() => void loadPrevious(data));
  const below = data.diff <= 0;
  const accent = below ? 'var(--income)' : 'var(--expense)';
  return h('section', { class: 'comparison' },
    h('div', { class: 'title-medium center' }, below ? 'Траты ниже среднего' : 'Траты выше среднего'),
    h('div', { class: 'headline-large center' }, `на ${money(Math.abs(data.diff))}`),
    previousDelta(data),
    comparisonChart(data.current_cumulative, data.average_cumulative, previous, data.day, data.days_in_month, accent),
    h('div', { class: 'chart-legend' },
      legendItem(accent, 'этот месяц'),
      previous.length ? legendItem('var(--primary)', 'прошлый') : null,
      legendItem('var(--muted-line)', 'среднее', true)),
    previous.length
      ? h('div', { class: 'tonal difference' },
          h('h3', null, 'Разница с прошлым месяцем по дням'),
          differenceChart(data.current_cumulative.map((v, i) => v - (previous[i] ?? 0))),
          h('p', null, 'Накопленным итогом: красное — потрачено больше, зелёное — меньше.'))
      : null,
    h('div', { class: 'two' },
      h('div', { class: 'tonal tile' }, h('b', { style: `color:${accent}` }, money(data.spent_to_date)), h('span', null, `Траты\nк ${data.day} числа`)),
      h('div', { class: 'tonal tile' }, h('b', null, money(data.average_to_date)), h('span', null, 'Средние траты\nк этому дню'))),
    data.below.length ? compareGroup('Здесь траты ниже среднего', data.below, true) : null,
    data.above.length ? compareGroup('Здесь траты выше среднего', data.above, false) : null,
    h('div', { class: 'footnote center' }, `Среднее — за ${data.months_compared} ${monthsWord(data.months_compared)} до этого`),
  );
}

function categoryPie(stats: CategoryStat[]): Child {
  const sorted = [...stats].sort((a, b) => b.actual - a.actual);
  const total = sorted.reduce((s, c) => s + c.actual, 0);
  return h('div', { class: 'pie' },
    donut(sorted.map((s) => ({ value: s.actual, color: s.color }))),
    h('div', { class: 'legend' },
      sorted.slice(0, 6).map((s) =>
        h('button', { class: 'plain legend-row', onclick: go(`#/history?category=${s.category_id}`) },
          h('i', { style: `background:${s.color}` }),
          h('span', { class: 'grow ellipsis' }, s.category_name),
          h('small', null, `${total > 0 ? ((s.actual / total) * 100).toFixed(0) : 0}%`)))),
  );
}

function newProjectDialog(): void {
  let name = '';
  dialog((close) => [
    h('h2', { class: 'dialog-title' }, 'Новый проект'),
    field({ label: 'Название', value: name, autofocus: true, title: 'Например «Дом на сутки»', onInput: (v) => (name = v) }),
    h('div', { class: 'dialog-actions' },
      h('button', { class: 'btn text', onclick: close }, 'Отмена'),
      h('button', {
        class: 'btn filled',
        onclick: () => {
          if (!name.trim()) return;
          close();
          void createProject(name.trim());
        },
      }, 'Создать')),
  ]);
}

function body(): Child {
  const summary = state.summary;
  if (!summary) {
    if (state.dataError) {
      return h('div', { class: 'load-error' },
        icon('cloud_off_rounded', { size: 48, color: 'var(--error)' }),
        h('b', null, 'Не удалось загрузить данные'),
        h('p', { class: 'muted small' }, state.dataError),
        h('button', { class: 'btn filled', onclick: () => void reloadLedgerData() }, icon('refresh', { size: 18 }), 'Повторить'));
    }
    return h('div', { class: 'center fill' }, spinner());
  }
  const expenses = summary.by_category.filter((c) => c.type === 'expense' && c.actual > 0);
  const comparison = state.spendingComparison;
  return h('div', { class: 'dashboard' },
    h('div', { class: 'two' },
      statCard('Доход', money(summary.total_income), 'var(--income)', 'trending_up_rounded'),
      statCard('Расход', money(summary.total_expense), 'var(--expense)', 'trending_down_rounded')),
    h('div', { class: 'gap-12' },
      statCard('Баланс за месяц', money(summary.balance), summary.balance >= 0 ? 'var(--income)' : 'var(--expense)', 'account_balance_wallet_outlined')),
    h('button', { class: 'history-row', onclick: go('#/history') },
      icon('receipt_long_outlined', { size: 20 }), h('span', { class: 'grow' }, 'Вся история операций'), icon('chevron_right_rounded')),
    state.budgetHoles?.holes.length ? holesSection(state.budgetHoles.holes) : null,
    h('div', { class: 'gap-20' }, widerTotals()),
    h('div', { class: 'gap-24' }, comparison && comparison.months_compared > 0 ? comparisonCard(comparison) : null),
    h('div', { class: 'gap-24' }, sectionTitle('Динамика баланса'), h('div', { class: 'gap-12' }, balanceChart(state.timeseries))),
    h('div', { class: 'gap-24' },
      sectionTitle('Расходы по категориям', h('button', { class: 'btn text', onclick: go('#/history') }, 'Показать всё')),
      h('div', { class: 'gap-12' },
        expenses.length ? categoryPie(expenses) : h('p', { class: 'center pad' }, 'Пока нет расходов за этот месяц'))),
    h('div', { class: 'gap-24' },
      sectionTitle('Проекты', h('button', { class: 'btn text', onclick: newProjectDialog }, icon('add', { size: 18 }), 'Новый')),
      h('div', { class: 'gap-12' },
        state.projects.length === 0
          ? h('p', { class: 'muted' }, 'Пока нет проектов в этом разделе')
          : state.projects.map((project) => {
              const actual = summary.by_project.find((p) => p.project_id === project.id)?.actual ?? 0;
              return h('button', { class: 'card tile-row', key: `p${project.id}`, onclick: go(`#/history?project=${project.id}`) },
                icon('folder_outlined', { color: 'var(--seed)' }),
                h('span', { class: 'grow body-large' }, project.name),
                h('b', { style: `color:var(--${actual >= 0 ? 'income' : 'expense'})` }, `${actual >= 0 ? '+' : ''}${actual.toFixed(0)} ₽`));
            }))),
  );
}

export function dashboardScreen(): Child {
  return [
    page(appBar(ledgerSwitcher(), periodSwitcher()), body(), { onpointerup: pullToRefresh, onpointerdown: pullStart }),
    addButton(() => transactionSheet()),
  ];
}

// Потянуть вниз, чтобы обновить — как RefreshIndicator.
let pullY: number | null = null;
function pullStart(e: PointerEvent): void {
  pullY = (e.currentTarget as HTMLElement).scrollTop === 0 && e.pointerType === 'touch' ? e.clientY : null;
}
function pullToRefresh(e: PointerEvent): void {
  if (pullY !== null && e.clientY - pullY > 90) void refresh();
  pullY = null;
}

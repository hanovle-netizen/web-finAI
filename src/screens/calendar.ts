// calendar_screen.dart.
import { h, type Child } from '../dom';
import { dateRu, daysInMonth, fromIso, periodOf, sameDay, serverUtc, shortTime, toIso, whole } from '../format';
import { render } from '../render';
import { categoryById, deleteRecurringPlan, materializeRecurringTask, setPeriod, state, updateNote } from '../state';
import type { Note, RecurringPlan, RecurringTask, Transaction } from '../types';
import { badge } from '../ui/categories';
import { addButton, appBar, iconButton, ledgerSwitcher, page, sectionTitle } from '../ui/common';
import { icon } from '../ui/icons';
import { confirmDialog } from '../ui/overlay';
import { monthGrid } from '../ui/pickers';
import { noteSheet, PRIORITY_COLORS, transactionSheet } from '../ui/sheets';

let selected = new Date();
let doneOpen = false;

function planMatches(plan: RecurringPlan, day: Date): boolean {
  // План не показывается в месяцах до своего создания.
  const created = serverUtc(plan.created_at);
  if (day < new Date(created.getFullYear(), created.getMonth(), 1)) return false;
  return day.getDate() === Math.min(plan.day_of_month, daysInMonth(day));
}

function taskMatches(task: RecurringTask, day: Date): boolean {
  if (task.recur_type === 'daily') return true;
  if (task.recur_type === 'weekly') return (day.getDay() || 7) === task.recur_day;
  return day.getDate() === Math.min(task.recur_day ?? 1, daysInMonth(day));
}

export const noteTitle = (n: Note): string => n.title || n.text;

export const checkbox = (checked: boolean, onChange: (v: boolean) => void) =>
  h('input', {
    type: 'checkbox', class: 'checkbox', checked, 'aria-label': 'Выполнено',
    onclick: (e: Event) => e.stopPropagation(),
    onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked),
  });

interface Tile {
  key: string;
  leading?: Child;
  title: string;
  subtitle?: string | null;
  trailing?: Child;
  onclick?: () => void;
  oncontextmenu?: (e: Event) => void;
  class?: string;
  titleClass?: string;
  style?: string;
}

export function listCard(t: Tile): HTMLElement {
  return h('div', {
    class: `card list-card ${t.class ?? ''}${t.onclick ? ' tappable' : ''}`, key: t.key, style: t.style,
    onclick: t.onclick, oncontextmenu: t.oncontextmenu, role: t.onclick ? 'button' : undefined, tabindex: t.onclick ? 0 : undefined,
  },
    t.leading,
    h('div', { class: 'grow' },
      h('div', { class: `body-large ${t.titleClass ?? ''}` }, t.title),
      t.subtitle ? h('div', { class: 'sub' }, t.subtitle) : null),
    t.trailing,
  );
}

const priorityDot = (n: { priority: Note['priority'] }) =>
  n.priority ? h('i', { class: 'priority-dot', style: `background:${PRIORITY_COLORS[n.priority]}` }) : null;

export function noteCard(n: Note, key: string): HTMLElement {
  const done = n.is_task && n.status === 'done';
  const parts = [n.time ? shortTime(n.time) : '', n.title ? n.text : ''].filter(Boolean);
  return listCard({
    key,
    leading: n.is_task
      ? checkbox(done, (v) => void updateNote(n.id, { status: v ? 'done' : 'todo' }))
      : icon('sticky_note_2_outlined', { color: 'var(--seed)' }),
    title: noteTitle(n),
    titleClass: done ? 'struck' : '',
    subtitle: parts.join(' · '),
    trailing: n.is_task ? priorityDot(n) : null,
    onclick: () => noteSheet({ existing: n }),
  });
}

const signed = (t: { type: string; amount: number }) =>
  h('b', { class: 'amount', style: `color:var(--${t.type === 'income' ? 'income' : 'expense'})` },
    `${t.type === 'income' ? '+' : '-'}${whole(t.amount)} ₽`);

function planCard(p: RecurringPlan, dayTx: Transaction[]): Child {
  const category = categoryById(p.category_id)?.name ?? '';
  const tone = p.type === 'income' ? 'var(--income)' : 'var(--expense)';
  const recorded = dayTx.some((t) => t.category_id === p.category_id && t.type === p.type && Math.abs(t.amount - p.amount) < 0.01);
  const remove = async (e: Event) => {
    e.preventDefault();
    const yes = await confirmDialog({
      title: 'Удалить регулярный платёж?',
      text: `«${p.description || category}» — ${whole(p.amount)} ₽ каждое ${p.day_of_month} число. Он перестанет появляться в календаре и учитываться в плане.`,
      ok: 'Удалить',
    });
    if (yes) await deleteRecurringPlan(p.id);
  };
  return listCard({
    key: `plan${p.id}`,
    style: `background:color-mix(in srgb, ${tone} 8%, var(--card))`,
    leading: icon('repeat_rounded', { color: 'var(--seed)' }),
    title: `Ожидается: ${p.description || category}`,
    subtitle: `Регулярный план · ${category}`,
    // Долгое нажатие на телефоне вызывает то же меню, что и правая кнопка мыши.
    oncontextmenu: (e) => void remove(e),
    trailing: [
      signed(p),
      recorded
        ? null
        : iconButton('check_circle_outline', 'Подтвердить списание', () =>
            transactionSheet({ date: selected, type: p.type, amount: p.amount, categoryId: p.category_id, description: p.description })),
    ],
  });
}

export function calendarScreen(): Child {
  const period = state.period;
  const dayTx = state.transactions.filter((t) => sameDay(fromIso(t.date), selected));
  const allNotes = state.notes.filter((n) => n.date && sameDay(fromIso(n.date), selected));
  const notes = allNotes.filter((n) => !(n.is_task && n.status === 'done'));
  const done = allNotes.filter((n) => n.is_task && n.status === 'done');
  const plans = state.recurringPlans.filter((p) => planMatches(p, selected));
  const tasks = state.recurringTasks.filter((r) => taskMatches(r, selected) && !allNotes.some((n) => n.recurring_task_id === r.id));

  const events = (day: Date) => {
    const iso = toIso(day);
    return (
      state.transactions.filter((t) => t.date === iso).length +
      state.recurringPlans.filter((p) => planMatches(p, day)).length +
      state.notes.filter((n) => n.date === iso).length +
      state.recurringTasks.filter((r) => taskMatches(r, day)).length
    );
  };

  const body = h('div', { class: 'calendar' },
    h('div', { class: 'card calendar-card' },
      monthGrid({
        period,
        selected,
        events,
        onSelect: (day) => {
          selected = day;
          if (periodOf(day) !== period) void setPeriod(periodOf(day));
          render();
        },
        onPeriod: (p) => void setPeriod(p),
      })),
    sectionTitle(dateRu(selected),
      h('button', { class: 'btn text', onclick: () => noteSheet({ date: selected }) }, icon('note_add_outlined', { size: 18 }), 'Заметка')),
    !allNotes.length && !dayTx.length && !plans.length && !tasks.length
      ? h('p', { class: 'center pad-24' }, 'Ничего нет на этот день')
      : null,
    plans.map((p) => planCard(p, dayTx)),
    tasks.map((r) =>
      listCard({
        key: `rule${r.id}`,
        style: 'background:color-mix(in srgb, var(--seed) 6%, var(--card))',
        leading: checkbox(false, () => void materializeRecurringTask(r.id, toIso(selected))),
        title: r.title || r.text,
        subtitle: `Повторяющаяся задача · ${r.text}`,
        trailing: priorityDot(r),
      })),
    notes.map((n) => noteCard(n, `note${n.id}`)),
    done.length
      ? h('div', { class: 'card done-block', key: 'done' },
          h('button', { class: 'plain done-head', 'aria-expanded': String(doneOpen), onclick: () => { doneOpen = !doneOpen; render(); } },
            h('span', { class: 'grow muted body-large' }, `Выполнено · ${done.length}`),
            icon('expand_more_rounded', { class: `rotate${doneOpen ? ' open' : ''}` })),
          doneOpen ? done.map((n) => noteCard(n, `done${n.id}`)) : null)
      : null,
    dayTx.map((t) => {
      const category = categoryById(t.category_id);
      return listCard({
        key: `tx${t.id}`,
        leading: badge(category?.icon ?? 'money', category?.color ?? (t.type === 'income' ? 'var(--income)' : 'var(--expense)')),
        title: category?.name ?? 'Без категории',
        subtitle: t.description,
        trailing: signed(t),
        onclick: () => transactionSheet({ existing: t }),
      });
    }),
    state.undated.length
      ? [
          h('div', { class: 'gap-20' },
            sectionTitle(`Без даты · ${state.undated.length}`,
              h('button', { class: 'btn text', onclick: () => { location.hash = '#/notes'; } }, 'Все заметки'))),
          state.undated.map((n) => noteCard(n, `undated${n.id}`)),
        ]
      : null,
  );

  return [
    page(
      appBar('Календарь',
        iconButton('view_kanban_outlined', 'Доска задач', () => { location.hash = '#/board'; }),
        iconButton('search_outlined', 'Все заметки', () => { location.hash = '#/notes'; }),
        ledgerSwitcher()),
      body,
    ),
    addButton(() => transactionSheet({ date: selected })),
  ];
}

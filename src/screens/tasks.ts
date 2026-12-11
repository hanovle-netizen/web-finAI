// notes_screen.dart, task_board_screen.dart и recurring_tasks_screen.dart.
import { api } from '../api';
import { h, type Child } from '../dom';
import { dateRu, dayTitleYear, fromIso, shortTime, toIso } from '../format';
import { render } from '../render';
import {
  addRecurringTask, compareNotes, deleteRecurringTask, state, updateNote, updateRecurringTask,
} from '../state';
import type { Note, RecurType, RecurringTask, TaskPriority, TaskStatus } from '../types';
import { addButton, backBar, chip, emptyState, field, iconButton, page, searchBox, spinner } from '../ui/common';
import { icon } from '../ui/icons';
import { confirmDialog, dialog } from '../ui/overlay';
import { noteSheet, PRIORITY_COLORS, PRIORITY_LABELS, STATUS_LABELS } from '../ui/sheets';
import { checkbox, noteTitle } from './calendar';

// Все заметки раздела без привязки к месяцу — у календаря в состоянии лежит только выбранный.
let all: Note[] = [];
let loading = false;
let seen: Note[] | null = null;

async function loadAll(): Promise<void> {
  const id = state.currentLedgerId;
  if (id === null) return;
  const notes = await api.notes(id).catch(() => []);
  if (id !== state.currentLedgerId) return;
  all = notes;
  loading = false;
  render();
}

function refreshIfChanged(): void {
  if (seen === state.notes) return;
  seen = state.notes;
  void loadAll();
}

const byDate = (a: Note, b: Note, direction: 1 | -1): number => {
  if (!a.date || !b.date) return a.date === b.date ? compareNotes(a, b) : a.date ? -1 : 1;
  return direction * a.date.localeCompare(b.date) || compareNotes(a, b);
};

const overdue = (n: Note): boolean => n.is_task && n.status !== 'done' && n.date !== null && n.date <= toIso(new Date()); // как во Flutter: срок сегодня уже «просрочено»
const isDone = (n: Note): boolean => n.is_task && n.status === 'done';
const dot = (priority: TaskPriority | null) =>
  priority ? h('i', { class: 'priority-dot', style: `background:${PRIORITY_COLORS[priority]}` }) : null;

let query = '';
let filter: 'all' | 'notes' | 'tasks' = 'all';
let showDone = false;

export function enterNotes(): void {
  query = '';
  filter = 'all';
  showDone = false;
  loading = true;
  all = [];
  seen = null;
}

function noteRow(n: Note): HTMLElement {
  const late = overdue(n);
  const when = n.date === null
    ? 'Без даты'
    : `${dayTitleYear(fromIso(n.date))}${n.time ? ` в ${shortTime(n.time)}` : ''}`;
  const subtitle = [when, late ? 'просрочено' : '', n.title ? n.text : ''].filter(Boolean).join(' · ');
  return h('div', { class: 'list-tile', key: `n${n.id}` },
    n.is_task
      ? checkbox(isDone(n), (v) => void updateNote(n.id, { status: v ? 'done' : 'todo' }))
      : icon('sticky_note_2_outlined', { color: 'var(--seed)' }),
    h('button', { class: 'grow tile-main', onclick: () => noteSheet({ existing: n }) },
      h('span', { class: `body-large${isDone(n) ? ' struck' : ''}` }, noteTitle(n)),
      h('span', { class: `sub clamp${late ? ' danger-text' : ''}` }, subtitle)),
    n.is_task ? dot(n.priority) : null);
}

export function notesScreen(): Child {
  refreshIfChanged();
  const q = query.trim().toLowerCase();
  const list = all
    .filter((n) => filter === 'all' || (filter === 'tasks') === n.is_task)
    .filter((n) => showDone || !isDone(n))
    .filter((n) => !q || n.text.toLowerCase().includes(q) || (n.title ?? '').toLowerCase().includes(q))
    .sort((a, b) => byDate(a, b, -1));
  const pick = (value: typeof filter, label: string) => chip(label, filter === value, () => { filter = value; render(); });
  return [
    page(backBar('Все заметки'),
      h('div', { class: 'with-fab' },
        h('div', { class: 'pad-x' },
          h('div', { class: 'on-card' }, searchBox(query, 'Поиск по тексту заметки', (v) => { query = v; render(); })),
          h('div', { class: 'chips' },
            pick('all', 'Все'), pick('notes', 'Заметки'), pick('tasks', 'Задачи'),
            h('span', { class: 'grow' }),
            chip('Выполненные', showDone, () => { showDone = !showDone; render(); }))),
        loading
          ? emptyState(spinner())
          : list.length ? list.map(noteRow) : emptyState(q ? 'Ничего не найдено' : 'Пока пусто'))),
    addButton(() => noteSheet(), 'Новая заметка'),
  ];
}

let showDoneColumn = false;
let dragged: Note | null = null;

export function enterBoard(): void {
  showDoneColumn = false;
  dragged = null;
  loading = true;
  all = [];
  seen = null;
}

function taskCard(n: Note): HTMLElement {
  const late = overdue(n);
  return h('div', {
    class: 'card task-card tappable', key: `t${n.id}`, draggable: 'true', role: 'button', tabindex: 0,
    onclick: () => noteSheet({ existing: n }),
    ondragstart: (e: DragEvent) => {
      dragged = n;
      e.dataTransfer?.setData('text/plain', String(n.id));
    },
  },
    n.priority ? h('i', { class: 'priority-bar', style: `background:${PRIORITY_COLORS[n.priority]}` }) : null,
    h('div', { class: 'grow' },
      h('div', { class: 'medium clamp' }, noteTitle(n)),
      n.title ? h('div', { class: 'small clamp' }, n.text) : null,
      n.date
        ? h('div', { class: `task-date${late ? ' danger-text' : ''}` },
            icon('event_outlined', { size: 14 }),
            `${dateRu(fromIso(n.date))}${n.time ? ` в ${shortTime(n.time)}` : ''}${late ? ' · просрочено' : ''}`)
        : null));
}

function column(status: TaskStatus): HTMLElement {
  const items = all.filter((n) => n.is_task && n.status === status).sort((a, b) => byDate(a, b, 1));
  return h('div', {
    class: 'board-column', key: status,
    ondragover: (e: DragEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).classList.add('over');
    },
    ondragleave: (e: DragEvent) => (e.currentTarget as HTMLElement).classList.remove('over'),
    ondrop: (e: DragEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).classList.remove('over');
      const task = dragged;
      dragged = null;
      if (task && task.status !== status) void updateNote(task.id, { status });
    },
  },
    h('h4', null, `${STATUS_LABELS[status]} · ${items.length}`),
    items.length ? items.map(taskCard) : h('p', { class: 'muted pad-16' }, 'Пусто'));
}

export function boardScreen(): Child {
  refreshIfChanged();
  const statuses = (Object.keys(STATUS_LABELS) as TaskStatus[]).filter((s) => showDoneColumn || s !== 'done');
  return [
    page(backBar('Доска задач',
      iconButton(showDoneColumn ? 'visibility_outlined' : 'visibility_off_outlined',
        showDoneColumn ? 'Скрыть выполненные' : 'Показать выполненные',
        () => { showDoneColumn = !showDoneColumn; render(); }),
      iconButton('repeat_rounded', 'Повторяющиеся задачи', () => { location.hash = '#/recurring'; })),
      loading ? emptyState(spinner()) : h('div', { class: 'board' }, statuses.map(column))),
    addButton(() => noteSheet({ isTask: true }), 'Новая задача'),
  ];
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const RECUR_LABELS: Record<RecurType, string> = { daily: 'Каждый день', weekly: 'Раз в неделю', monthly: 'Раз в месяц' };

function ruleSubtitle(r: RecurringTask): string {
  const day = r.recur_day === null ? '' : r.recur_type === 'weekly' ? WEEKDAYS[r.recur_day - 1] ?? ''
    : r.recur_type === 'monthly' ? `${r.recur_day} число` : '';
  return [RECUR_LABELS[r.recur_type], day, r.title ? r.text : ''].filter(Boolean).join(' · ');
}

function ruleDialog(existing?: RecurringTask): void {
  const form = {
    title: existing?.title ?? '',
    text: existing?.text ?? '',
    type: (existing?.recur_type ?? 'daily') as RecurType,
    day: String(existing?.recur_day ?? 1),
    priority: (existing?.priority ?? null) as TaskPriority | null,
  };
  const set = (patch: Partial<typeof form>) => {
    Object.assign(form, patch);
    render();
  };
  dialog((close) => {
    const save = async () => {
      const text = form.text.trim();
      const max = form.type === 'weekly' ? 7 : 31;
      const day = Math.min(max, Math.max(1, Math.trunc(Number(form.day)) || 1));
      if (!text) return;
      const data = {
        text,
        title: form.title.trim() || null,
        priority: form.priority,
        recur_type: form.type,
        recur_day: form.type === 'daily' ? null : day,
      };
      if (existing ? await updateRecurringTask(existing.id, data) : await addRecurringTask(data)) close();
    };
    return [
      h('h2', { class: 'dialog-title' }, existing ? 'Повторяющаяся задача' : 'Новая повторяющаяся задача'),
      field({ label: 'Заголовок (необязательно)', value: form.title, onInput: (v) => (form.title = v) }),
      field({ label: 'Что нужно делать', value: form.text, autofocus: !existing, onInput: (v) => (form.text = v) }),
      h('div', { class: 'chips' },
        (Object.keys(RECUR_LABELS) as RecurType[]).map((k) =>
          chip(RECUR_LABELS[k], form.type === k, () => set({ type: k, day: String(Math.min(Number(form.day) || 1, k === 'weekly' ? 7 : 31)) })))),
      form.type === 'weekly'
        ? h('div', { class: 'chips' }, WEEKDAYS.map((w, i) => chip(w, Number(form.day) === i + 1, () => set({ day: String(i + 1) }))))
        : null,
      form.type === 'monthly'
        ? field({ label: 'Число месяца (1-31)', value: form.day, type: 'number', onInput: (v) => (form.day = v) })
        : null,
      h('div', { class: 'chips' },
        chip('Без приоритета', form.priority === null, () => set({ priority: null })),
        (Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((k) =>
          chip(PRIORITY_LABELS[k], form.priority === k, () => set({ priority: k }), PRIORITY_COLORS[k]))),
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn text', onclick: close }, 'Отмена'),
        h('button', { class: 'btn filled', onclick: () => void save() }, existing ? 'Сохранить' : 'Добавить')),
    ];
  });
}

async function removeRule(r: RecurringTask): Promise<void> {
  const yes = await confirmDialog({
    title: 'Удалить повторяющуюся задачу?',
    text: `«${r.title || r.text}» перестанет появляться в календаре.`,
    ok: 'Удалить',
  });
  if (yes) await deleteRecurringTask(r.id);
}

export function recurringScreen(): Child {
  return [
    page(backBar('Повторяющиеся задачи'),
      h('div', { class: 'with-fab' },
        state.recurringTasks.length
          ? state.recurringTasks.map((r) =>
              h('div', { class: 'list-tile', key: `r${r.id}` },
                r.priority ? dot(r.priority) : icon('repeat_rounded', { color: 'var(--seed)' }),
                h('button', { class: 'grow tile-main', onclick: () => ruleDialog(r) },
                  h('span', { class: 'body-large' }, r.title || r.text),
                  h('span', { class: 'sub' }, ruleSubtitle(r))),
                iconButton('delete_outline', 'Удалить', () => void removeRule(r))))
          : emptyState('Пока нет повторяющихся задач'))),
    addButton(() => ruleDialog(), 'Новая повторяющаяся задача'),
  ];
}

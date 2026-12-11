// Шторки добавления операции и заметки/задачи — widgets/add_transaction_sheet.dart и NoteTaskSheet.
import { h } from '../dom';
import { dateRu, fromIso, shortTime, toIso, whole } from '../format';
import { render } from '../render';
import {
  addNote, addTransaction, deleteNote, deleteTransaction, state, updateNote, updateTransaction,
} from '../state';
import type { Note, TaskPriority, TaskStatus, Transaction, TxType } from '../types';
import { badge, categoryGlyph } from './categories';
import { chip, field, iconButton, pickerField, pill, selectField, spinner, typeToggle } from './common';
import { icon } from './icons';
import { confirmDialog, sheet, type Close } from './overlay';
import { pickDate, pickTime } from './pickers';

export { badge };

export const PRIORITY_COLORS: Record<TaskPriority, string> = {
  low: 'var(--income)', medium: '#fdcb6e', high: 'var(--expense)',
};
export const PRIORITY_LABELS: Record<TaskPriority, string> = { low: 'Низкий', medium: 'Средний', high: 'Высокий' };
export const STATUS_LABELS: Record<TaskStatus, string> = { todo: 'К выполнению', in_progress: 'В работе', done: 'Готово' };

const errorLine = (text: string | null) => (text ? h('p', { class: 'error-text' }, text) : null);

const saveButton = (saving: boolean, onclick: () => void) =>
  h('button', { class: 'btn filled wide', onclick, disabled: saving }, saving ? spinner(20) : 'Сохранить');

const deleteButton = (label: string, saving: boolean, onclick: () => void) =>
  h('button', { class: 'btn outlined wide danger-text', onclick, disabled: saving }, icon('delete_outline', { size: 18 }), label);

interface Prefill {
  existing?: Transaction;
  date?: Date;
  type?: TxType;
  amount?: number;
  categoryId?: number;
  description?: string | null;
}

export function transactionSheet(p: Prefill = {}): void {
  const existing = p.existing;
  const form = {
    type: (existing?.type ?? p.type ?? 'expense') as TxType,
    amount: existing ? whole(existing.amount) : p.amount !== undefined ? whole(p.amount) : '',
    description: existing?.description ?? p.description ?? '',
    categoryId: existing?.category_id ?? p.categoryId ?? null,
    projectId: existing?.project_id ?? null,
    date: existing ? fromIso(existing.date) : (p.date ?? new Date()),
    saving: false,
    error: null as string | null,
  };

  const finish = (ok: boolean, close: Close, fallback: string) => {
    form.saving = false;
    // Ошибка видна прямо в шторке: введённое не должно пропасть.
    if (ok) close();
    else {
      form.error = state.lastFailure ?? fallback;
      render();
    }
  };

  sheet((close) => {
    const categories = state.categories.filter((c) => c.type === form.type);
    const category = categories.find((c) => c.id === form.categoryId) ?? categories[0];

    const save = async () => {
      const amount = Number(form.amount.replace(',', '.'));
      if (!(amount > 0) || !category) return;
      form.saving = true;
      form.error = null;
      render();
      const common = {
        amount,
        category_id: category.id,
        project_id: form.projectId,
        date: toIso(form.date),
        description: form.description.trim() || null,
      };
      const ok = existing ? await updateTransaction(existing.id, common) : await addTransaction({ ...common, type: form.type }, false);
      finish(ok, close, 'Не удалось сохранить');
    };

    const remove = async (item: Transaction) => {
      const yes = await confirmDialog({
        title: 'Удалить операцию?',
        text: `${item.type === 'income' ? 'Доход' : 'Трата'} ${whole(item.amount)} ₽. Отменить будет нельзя.`,
        ok: 'Удалить',
      });
      if (!yes) return;
      form.saving = true;
      render();
      finish(await deleteTransaction(item.id), close, 'Не удалось удалить');
    };

    return [
      // Тип операции после создания не меняется: категория перестала бы подходить.
      typeToggle(form.type, existing ? null : (v) => { form.type = v; render(); }),
      field({
        label: 'Сумма', value: form.amount, suffix: '₽', inputmode: 'decimal', autofocus: true,
        onInput: (v) => (form.amount = v),
      }),
      selectField(
        'Категория',
        categories.map((c) => ({
          value: c.id,
          content: () => [icon(categoryGlyph(c.icon), { size: 18, color: c.color }), h('span', null, c.name)],
        })),
        category?.id ?? -1,
        (v) => { form.categoryId = v; render(); },
      ),
      state.projects.length
        ? selectField<number | null>(
            'Проект (необязательно)',
            [{ value: null, content: () => 'Без проекта' }, ...state.projects.map((pr) => ({ value: pr.id as number | null, content: () => pr.name }))],
            form.projectId,
            (v) => { form.projectId = v; render(); },
          )
        : null,
      field({ label: 'Комментарий (необязательно)', value: form.description, onInput: (v) => (form.description = v) }),
      pickerField('Дата', dateRu(form.date), () => pickDate(form.date, (d) => { form.date = d; render(); })),
      errorLine(form.error),
      saveButton(form.saving, () => void save()),
      existing ? deleteButton('Удалить операцию', form.saving, () => void remove(existing)) : null,
    ];
  });
}

export function noteSheet(options: { existing?: Note; date?: Date; isTask?: boolean; onDone?: () => void } = {}): void {
  const existing = options.existing;
  const form = {
    title: existing?.title ?? '',
    text: existing?.text ?? '',
    isTask: existing?.is_task ?? options.isTask ?? false,
    status: (existing?.status ?? 'todo') as TaskStatus,
    priority: (existing?.priority ?? null) as TaskPriority | null,
    date: existing ? (existing.date ? fromIso(existing.date) : null) : (options.date ?? null),
    time: existing?.time ? shortTime(existing.time) : (null as string | null),
    saving: false,
    error: null as string | null,
  };
  const set = (patch: Partial<typeof form>) => {
    Object.assign(form, patch);
    render();
  };

  sheet((close) => {
    const finish = (ok: boolean, fallback: string) => {
      if (ok) {
        close();
        options.onDone?.();
      } else set({ saving: false, error: state.lastFailure ?? fallback });
    };

    const save = async () => {
      const text = form.text.trim();
      if (!text) return;
      set({ saving: true, error: null });
      const title = form.title.trim();
      const data = {
        text,
        title: title || null,
        date: form.date ? toIso(form.date) : null,
        time: form.time,
        is_task: form.isTask,
        status: form.isTask ? form.status : existing ? undefined : ('todo' as TaskStatus),
        priority: form.isTask ? form.priority : undefined,
      };
      finish(existing ? await updateNote(existing.id, data, false) : await addNote(data, false), 'Не удалось сохранить');
    };

    const remove = async (item: Note) => {
      const yes = await confirmDialog({
        title: form.isTask ? 'Удалить задачу?' : 'Удалить заметку?',
        text: 'Отменить будет нельзя.',
        ok: 'Удалить',
      });
      if (!yes) return;
      set({ saving: true });
      finish(await deleteNote(item.id, false), 'Не удалось удалить');
    };

    return [
      pill(
        [{ value: false, label: 'Заметка', color: 'var(--seed)' }, { value: true, label: 'Задача', color: 'var(--seed)' }],
        form.isTask,
        (v) => set({ isTask: v }),
      ),
      field({ label: 'Заголовок (необязательно)', value: form.title, onInput: (v) => (form.title = v) }),
      field({
        label: form.isTask ? 'Что нужно сделать' : 'Текст заметки', value: form.text, multiline: true,
        autofocus: !existing, onInput: (v) => (form.text = v),
      }),
      h('div', { class: 'two' },
        pickerField(
          'Дата',
          form.date ? dateRu(form.date) : 'Без даты',
          () => pickDate(form.date ?? new Date(), (d) => set({ date: d })),
          // Время без даты не имеет смысла — убираются вместе.
          form.date ? iconButton('close', 'Убрать дату', () => set({ date: null, time: null })) : null,
        ),
        pickerField(
          'Время',
          form.time ?? 'Без времени',
          form.date ? () => pickTime(form.time, (t) => set({ time: t })) : null,
          form.time ? iconButton('close', 'Убрать время', () => set({ time: null })) : null,
        ),
      ),
      form.isTask
        ? [
            h('span', { class: 'label-medium' }, 'Статус'),
            h('div', { class: 'chips' },
              (Object.keys(STATUS_LABELS) as TaskStatus[]).map((s) => chip(STATUS_LABELS[s], form.status === s, () => set({ status: s })))),
            h('span', { class: 'label-medium' }, 'Приоритет'),
            h('div', { class: 'chips' },
              chip('Без приоритета', form.priority === null, () => set({ priority: null })),
              (Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((k) =>
                chip(PRIORITY_LABELS[k], form.priority === k, () => set({ priority: k }), PRIORITY_COLORS[k]))),
          ]
        : null,
      errorLine(form.error),
      saveButton(form.saving, () => void save()),
      existing ? deleteButton(form.isTask ? 'Удалить задачу' : 'Удалить заметку', form.saving, () => void remove(existing)) : null,
    ];
  });
}

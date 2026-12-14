// Заметки, задачи и правила повторяющихся задач открытого раздела.
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api, type NoteInput, type RecurringTaskInput } from '../api';
import { daysInMonth, fromIso, toIso } from '../format';
import type { Note, RecurringTask } from '../types';
import { useSessionStore } from './session';

/** Внутри дня: сначала записи со временем, затем без него. */
export function compareNotes(a: Note, b: Note): number {
  if (!a.time && !b.time) return a.id - b.id;
  if (!a.time) return 1;
  if (!b.time) return -1;
  return a.time.localeCompare(b.time) || a.id - b.id;
}

export const useNotesStore = defineStore('notes', () => {
  const session = () => useSessionStore();

  const notes = ref<Note[]>([]);
  /** Все заметки без даты — для блока «Без даты» в календаре. */
  const undated = ref<Note[]>([]);
  const recurringTasks = ref<RecurringTask[]>([]);

  function reset(): void {
    notes.value = [];
    undated.value = [];
    recurringTasks.value = [];
  }

  async function loadNotes(): Promise<void> {
    const period = session().period;
    const first = fromIso(`${period}-01`);
    const from = toIso(first);
    const to = `${period}-${daysInMonth(first)}`;
    await Promise.all([
      session().forLedger((id) => api.notes(id, from, to), (v) => (notes.value = v.sort(compareNotes))),
      session().forLedger((id) => api.notes(id), (v) => {
        undated.value = v.filter((n) => !n.date && !(n.is_task && n.status === 'done'));
      }),
    ]);
  }

  const loadRecurringTasks = () => session().forLedger(api.recurringTasks, (v) => (recurringTasks.value = v));

  const changeNotes = (action: () => Promise<unknown>, surface = true) =>
    session().mutate(async () => {
      await action();
      await loadNotes();
    }, surface);

  const addNote = (data: NoteInput, surface = true) =>
    changeNotes(() => api.createNote({ ...data, ledger_id: session().ledgerId() }), surface);
  const updateNote = (id: number, data: NoteInput, surface = true) => changeNotes(() => api.updateNote(id, data), surface);
  const deleteNote = (id: number, surface = true) => changeNotes(() => api.deleteNote(id), surface);
  const materializeRecurringTask = (ruleId: number, date: string) =>
    changeNotes(() => api.materializeRecurringTask(ruleId, date, 'done'));

  const changeRules = (action: () => Promise<unknown>) =>
    session().mutate(async () => {
      await action();
      await loadRecurringTasks();
    });

  const addRecurringTask = (data: RecurringTaskInput) =>
    changeRules(() => api.createRecurringTask({ ...data, ledger_id: session().ledgerId() } as RecurringTaskInput));
  const updateRecurringTask = (id: number, data: RecurringTaskInput) => changeRules(() => api.updateRecurringTask(id, data));
  const deleteRecurringTask = (id: number) => changeRules(() => api.deleteRecurringTask(id));

  return {
    notes, undated, recurringTasks, reset, loadNotes, loadRecurringTasks, addNote, updateNote, deleteNote,
    materializeRecurringTask, addRecurringTask, updateRecurringTask, deleteRecurringTask,
  };
});

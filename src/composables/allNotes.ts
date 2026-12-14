// Все заметки раздела без привязки к месяцу — в состоянии календаря лежит только выбранный.
import { ref, watch } from 'vue';
import { api } from '../api';
import { toIso } from '../format';
import { compareNotes, useNotesStore } from '../stores/notes';
import { useSessionStore } from '../stores/session';
import type { Note } from '../types';

export function useAllNotes() {
  const session = useSessionStore();
  const store = useNotesStore();
  const all = ref<Note[]>([]);
  const loading = ref(true);

  // Заметки месяца перечитываются после любой правки — тогда обновляется и полный список.
  watch(() => store.notes, async () => {
    const id = session.currentLedgerId;
    if (id === null) return;
    const notes = await api.notes(id).catch(() => []);
    if (id !== session.currentLedgerId) return;
    all.value = notes;
    loading.value = false;
  }, { immediate: true });

  return { all, loading };
}

export const byDate = (a: Note, b: Note, direction: 1 | -1): number => {
  if (!a.date || !b.date) return a.date === b.date ? compareNotes(a, b) : a.date ? -1 : 1;
  return direction * a.date.localeCompare(b.date) || compareNotes(a, b);
};

/** Как во Flutter: срок сегодня уже «просрочено». */
export const overdue = (n: Note): boolean => n.is_task && n.status !== 'done' && n.date !== null && n.date <= toIso(new Date());
export const isDone = (n: Note): boolean => n.is_task && n.status === 'done';

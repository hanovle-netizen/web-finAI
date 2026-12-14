<!-- Заметка или задача — NoteTaskSheet из мобильного приложения. -->
<script setup lang="ts">
import { computed, reactive } from 'vue';
import { PRIORITIES, PRIORITY_COLORS, PRIORITY_LABELS, STATUSES, STATUS_LABELS } from '../../composables/labels';
import { dateRu, fromIso, shortTime, toIso } from '../../format';
import { useNotesStore } from '../../stores/notes';
import { useSessionStore } from '../../stores/session';
import { useUiStore } from '../../stores/ui';
import type { Note, TaskPriority, TaskStatus } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import BaseSpinner from '../base/BaseSpinner.vue';
import ChipButton from '../base/ChipButton.vue';
import IconButton from '../base/IconButton.vue';
import PickerField from '../base/PickerField.vue';
import PillToggle from '../base/PillToggle.vue';
import TextField from '../base/TextField.vue';
import DatePickerDialog from './DatePickerDialog.vue';
import TimePickerDialog from './TimePickerDialog.vue';

const props = defineProps<{ existing?: Note; date?: Date; isTask?: boolean; close: () => void }>();

const session = useSessionStore();
const notes = useNotesStore();
const ui = useUiStore();
const existing = props.existing;

const form = reactive({
  title: existing?.title ?? '',
  text: existing?.text ?? '',
  isTask: existing?.is_task ?? props.isTask ?? false,
  status: (existing?.status ?? 'todo') as TaskStatus,
  priority: (existing?.priority ?? null) as TaskPriority | null,
  date: existing ? (existing.date ? fromIso(existing.date) : null) : (props.date ?? null),
  time: existing?.time ? shortTime(existing.time) : (null as string | null),
  saving: false,
  error: null as string | null,
});

const kinds = [{ value: false, label: 'Заметка', color: 'var(--seed)' }, { value: true, label: 'Задача', color: 'var(--seed)' }];
const removeLabel = computed(() => (form.isTask ? 'Удалить задачу' : 'Удалить заметку'));

function finish(ok: boolean, fallback: string): void {
  form.saving = false;
  if (ok) props.close();
  else form.error = session.lastFailure ?? fallback;
}

async function save(): Promise<void> {
  const text = form.text.trim();
  if (!text) return;
  form.saving = true;
  form.error = null;
  const data = {
    text,
    title: form.title.trim() || null,
    date: form.date ? toIso(form.date) : null,
    time: form.time,
    is_task: form.isTask,
    status: form.isTask ? form.status : existing ? undefined : ('todo' as TaskStatus),
    priority: form.isTask ? form.priority : undefined,
  };
  finish(existing ? await notes.updateNote(existing.id, data, false) : await notes.addNote(data, false), 'Не удалось сохранить');
}

async function remove(item: Note): Promise<void> {
  const yes = await ui.confirm({
    title: form.isTask ? 'Удалить задачу?' : 'Удалить заметку?',
    text: 'Отменить будет нельзя.',
    ok: 'Удалить',
  });
  if (!yes) return;
  form.saving = true;
  finish(await notes.deleteNote(item.id, false), 'Не удалось удалить');
}

const pickDay = () => ui.dialog(DatePickerDialog, { initial: form.date ?? new Date(), done: (d: Date) => (form.date = d) });
const pickClock = () => ui.dialog(TimePickerDialog, { initial: form.time, done: (t: string) => (form.time = t) });
// Время без даты не имеет смысла — убираются вместе.
function clearDate(): void {
  form.date = null;
  form.time = null;
}
</script>

<template>
  <PillToggle v-model="form.isTask" :options="kinds" />
  <TextField v-model="form.title" label="Заголовок (необязательно)" />
  <TextField v-model="form.text" :label="form.isTask ? 'Что нужно сделать' : 'Текст заметки'" multiline :focus="!existing" />
  <div class="two">
    <PickerField label="Дата" @pick="pickDay">
      {{ form.date ? dateRu(form.date) : 'Без даты' }}
      <template v-if="form.date" #trailing><IconButton icon="close" label="Убрать дату" @click="clearDate" /></template>
    </PickerField>
    <PickerField label="Время" :disabled="!form.date" @pick="pickClock">
      {{ form.time ?? 'Без времени' }}
      <template v-if="form.time" #trailing><IconButton icon="close" label="Убрать время" @click="form.time = null" /></template>
    </PickerField>
  </div>
  <template v-if="form.isTask">
    <span class="label-medium">Статус</span>
    <div class="chips">
      <ChipButton v-for="s in STATUSES" :key="s" :label="STATUS_LABELS[s]" :selected="form.status === s" @click="form.status = s" />
    </div>
    <span class="label-medium">Приоритет</span>
    <div class="chips">
      <ChipButton label="Без приоритета" :selected="form.priority === null" @click="form.priority = null" />
      <ChipButton
        v-for="p in PRIORITIES" :key="p" :label="PRIORITY_LABELS[p]" :selected="form.priority === p"
        :dot="PRIORITY_COLORS[p]" @click="form.priority = p"
      />
    </div>
  </template>
  <p v-if="form.error" class="error-text">{{ form.error }}</p>
  <button type="button" class="btn filled wide" :disabled="form.saving" @click="save">
    <BaseSpinner v-if="form.saving" :size="20" /><template v-else>Сохранить</template>
  </button>
  <button v-if="existing" type="button" class="btn outlined wide danger-text" :disabled="form.saving" @click="remove(existing)">
    <AppIcon name="delete_outline" :size="18" />{{ removeLabel }}
  </button>
</template>

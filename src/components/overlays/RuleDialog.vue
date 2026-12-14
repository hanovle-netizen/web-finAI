<!-- Правило повторяющейся задачи. -->
<script setup lang="ts">
import { reactive } from 'vue';
import { PRIORITIES, PRIORITY_COLORS, PRIORITY_LABELS } from '../../composables/labels';
import { RECUR_LABELS, RECUR_TYPES, WEEKDAYS } from '../../composables/recurrence';
import { useNotesStore } from '../../stores/notes';
import type { RecurType, RecurringTask, TaskPriority } from '../../types';
import ChipButton from '../base/ChipButton.vue';
import TextField from '../base/TextField.vue';

const props = defineProps<{ existing?: RecurringTask; close: () => void }>();
const notes = useNotesStore();
const form = reactive({
  title: props.existing?.title ?? '',
  text: props.existing?.text ?? '',
  type: (props.existing?.recur_type ?? 'daily') as RecurType,
  day: String(props.existing?.recur_day ?? 1),
  priority: (props.existing?.priority ?? null) as TaskPriority | null,
});

function setType(type: RecurType): void {
  form.type = type;
  form.day = String(Math.min(Number(form.day) || 1, type === 'weekly' ? 7 : 31));
}

async function save(): Promise<void> {
  const text = form.text.trim();
  if (!text) return;
  const max = form.type === 'weekly' ? 7 : 31;
  const day = Math.min(max, Math.max(1, Math.trunc(Number(form.day)) || 1));
  const data = {
    text,
    title: form.title.trim() || null,
    priority: form.priority,
    recur_type: form.type,
    recur_day: form.type === 'daily' ? null : day,
  };
  const ok = props.existing ? await notes.updateRecurringTask(props.existing.id, data) : await notes.addRecurringTask(data);
  if (ok) props.close();
}
</script>

<template>
  <h2 class="dialog-title">{{ existing ? 'Повторяющаяся задача' : 'Новая повторяющаяся задача' }}</h2>
  <TextField v-model="form.title" label="Заголовок (необязательно)" />
  <TextField v-model="form.text" label="Что нужно делать" :focus="!existing" />
  <div class="chips">
    <ChipButton v-for="k in RECUR_TYPES" :key="k" :label="RECUR_LABELS[k]" :selected="form.type === k" @click="setType(k)" />
  </div>
  <div v-if="form.type === 'weekly'" class="chips">
    <ChipButton v-for="(w, i) in WEEKDAYS" :key="w" :label="w" :selected="Number(form.day) === i + 1" @click="form.day = String(i + 1)" />
  </div>
  <TextField v-if="form.type === 'monthly'" v-model="form.day" label="Число месяца (1-31)" type="number" />
  <div class="chips">
    <ChipButton label="Без приоритета" :selected="form.priority === null" @click="form.priority = null" />
    <ChipButton
      v-for="p in PRIORITIES" :key="p" :label="PRIORITY_LABELS[p]" :selected="form.priority === p"
      :dot="PRIORITY_COLORS[p]" @click="form.priority = p"
    />
  </div>
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn filled" @click="save">{{ existing ? 'Сохранить' : 'Добавить' }}</button>
  </div>
</template>

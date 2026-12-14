<!-- Колонка доски: задачи перетаскиваются между статусами. -->
<script setup lang="ts">
import { ref } from 'vue';
import { overdue } from '../composables/allNotes';
import { PRIORITY_COLORS, STATUS_LABELS } from '../composables/labels';
import { dateRu, fromIso, shortTime } from '../format';
import { useUiStore } from '../stores/ui';
import type { Note, TaskStatus } from '../types';
import AppIcon from './base/AppIcon.vue';
import NoteSheet from './overlays/NoteSheet.vue';

defineProps<{ status: TaskStatus; tasks: Note[] }>();
const emit = defineEmits<{ drag: [task: Note]; dropTask: [] }>();
const ui = useUiStore();
const over = ref(false);

function start(e: DragEvent, task: Note): void {
  emit('drag', task);
  e.dataTransfer?.setData('text/plain', String(task.id));
}
function drop(): void {
  over.value = false;
  emit('dropTask');
}
const when = (n: Note) =>
  `${dateRu(fromIso(n.date!))}${n.time ? ` в ${shortTime(n.time)}` : ''}${overdue(n) ? ' · просрочено' : ''}`;
</script>

<template>
  <div class="board-column" :class="{ over }" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="drop">
    <h4>{{ STATUS_LABELS[status] }} · {{ tasks.length }}</h4>
    <p v-if="!tasks.length" class="muted pad-16">Пусто</p>
    <div
      v-for="n in tasks" :key="n.id" class="card task-card tappable" draggable="true" role="button" tabindex="0"
      @click="ui.sheet(NoteSheet, { existing: n })" @dragstart="start($event, n)"
    >
      <i v-if="n.priority" class="priority-bar" :style="{ background: PRIORITY_COLORS[n.priority] }"></i>
      <div class="grow">
        <div class="medium clamp">{{ n.title || n.text }}</div>
        <div v-if="n.title" class="small clamp">{{ n.text }}</div>
        <div v-if="n.date" class="task-date" :class="{ 'danger-text': overdue(n) }"><AppIcon name="event_outlined" :size="14" />{{ when(n) }}</div>
      </div>
    </div>
  </div>
</template>

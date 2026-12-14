<!-- task_board_screen.dart. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import EmptyState from '../components/base/EmptyState.vue';
import FabButton from '../components/base/FabButton.vue';
import IconButton from '../components/base/IconButton.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import BoardColumn from '../components/BoardColumn.vue';
import NoteSheet from '../components/overlays/NoteSheet.vue';
import { byDate, useAllNotes } from '../composables/allNotes';
import { STATUSES } from '../composables/labels';
import { useNotesStore } from '../stores/notes';
import { useUiStore } from '../stores/ui';
import type { Note, TaskStatus } from '../types';

const store = useNotesStore();
const ui = useUiStore();
const router = useRouter();
const { all, loading } = useAllNotes();
const showDone = ref(false);
let dragged: Note | null = null;

const columns = computed(() =>
  STATUSES.filter((s) => showDone.value || s !== 'done').map((status) => ({
    status,
    tasks: all.value.filter((n) => n.is_task && n.status === status).sort((a, b) => byDate(a, b, 1)),
  })));

function drop(status: TaskStatus): void {
  const task = dragged;
  dragged = null;
  if (task && task.status !== status) void store.updateNote(task.id, { status });
}
</script>

<template>
  <ScreenPage title="Доска задач" back>
    <template #actions>
      <IconButton
        :icon="showDone ? 'visibility_outlined' : 'visibility_off_outlined'"
        :label="showDone ? 'Скрыть выполненные' : 'Показать выполненные'" @click="showDone = !showDone"
      />
      <IconButton icon="repeat_rounded" label="Повторяющиеся задачи" @click="router.push('/recurring')" />
    </template>
    <EmptyState v-if="loading"><BaseSpinner /></EmptyState>
    <div v-else class="board">
      <BoardColumn
        v-for="c in columns" :key="c.status" :status="c.status" :tasks="c.tasks"
        @drag="dragged = $event" @drop-task="drop(c.status)"
      />
    </div>
  </ScreenPage>
  <FabButton label="Новая задача" @click="ui.sheet(NoteSheet, { isTask: true })" />
</template>

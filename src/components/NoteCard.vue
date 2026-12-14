<script setup lang="ts">
import { computed } from 'vue';
import { shortTime } from '../format';
import { useNotesStore } from '../stores/notes';
import { useUiStore } from '../stores/ui';
import type { Note } from '../types';
import AppIcon from './base/AppIcon.vue';
import PriorityDot from './base/PriorityDot.vue';
import TaskCheckbox from './base/TaskCheckbox.vue';
import ListCard from './ListCard.vue';
import NoteSheet from './overlays/NoteSheet.vue';

const props = defineProps<{ note: Note }>();
const done = computed(() => props.note.is_task && props.note.status === 'done');
const subtitle = computed(() =>
  [props.note.time ? shortTime(props.note.time) : '', props.note.title ? props.note.text : ''].filter(Boolean).join(' · '));
</script>

<template>
  <ListCard
    tappable :title="note.title || note.text" :title-class="done ? 'struck' : ''" :subtitle="subtitle"
    @click="useUiStore().sheet(NoteSheet, { existing: note })"
  >
    <template #leading>
      <TaskCheckbox v-if="note.is_task" :checked="done" @change="(v) => useNotesStore().updateNote(note.id, { status: v ? 'done' : 'todo' })" />
      <AppIcon v-else name="sticky_note_2_outlined" color="var(--seed)" />
    </template>
    <PriorityDot v-if="note.is_task" :priority="note.priority" />
  </ListCard>
</template>

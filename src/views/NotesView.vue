<!-- notes_screen.dart. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from '../components/base/AppIcon.vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import ChipButton from '../components/base/ChipButton.vue';
import EmptyState from '../components/base/EmptyState.vue';
import FabButton from '../components/base/FabButton.vue';
import PriorityDot from '../components/base/PriorityDot.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import SearchBox from '../components/base/SearchBox.vue';
import TaskCheckbox from '../components/base/TaskCheckbox.vue';
import NoteSheet from '../components/overlays/NoteSheet.vue';
import { byDate, isDone, overdue, useAllNotes } from '../composables/allNotes';
import { dayTitleYear, fromIso, shortTime } from '../format';
import { useNotesStore } from '../stores/notes';
import { useUiStore } from '../stores/ui';
import type { Note } from '../types';

type Filter = 'all' | 'notes' | 'tasks';
const FILTERS: [Filter, string][] = [['all', 'Все'], ['notes', 'Заметки'], ['tasks', 'Задачи']];

const store = useNotesStore();
const ui = useUiStore();
const { all, loading } = useAllNotes();
const query = ref('');
const filter = ref<Filter>('all');
const showDone = ref(false);

const list = computed(() => {
  const q = query.value.trim().toLowerCase();
  return all.value
    .filter((n) => filter.value === 'all' || (filter.value === 'tasks') === n.is_task)
    .filter((n) => showDone.value || !isDone(n))
    .filter((n) => !q || n.text.toLowerCase().includes(q) || (n.title ?? '').toLowerCase().includes(q))
    .sort((a, b) => byDate(a, b, -1));
});

function subtitle(n: Note): string {
  const when = n.date === null ? 'Без даты' : `${dayTitleYear(fromIso(n.date))}${n.time ? ` в ${shortTime(n.time)}` : ''}`;
  return [when, overdue(n) ? 'просрочено' : '', n.title ? n.text : ''].filter(Boolean).join(' · ');
}
</script>

<template>
  <ScreenPage title="Все заметки" back>
    <div class="with-fab">
      <div class="pad-x">
        <div class="on-card"><SearchBox v-model="query" hint="Поиск по тексту заметки" /></div>
        <div class="chips">
          <ChipButton v-for="[value, label] in FILTERS" :key="value" :label="label" :selected="filter === value" @click="filter = value" />
          <span class="grow"></span>
          <ChipButton label="Выполненные" :selected="showDone" @click="showDone = !showDone" />
        </div>
      </div>
      <EmptyState v-if="loading"><BaseSpinner /></EmptyState>
      <EmptyState v-else-if="!list.length">{{ query.trim() ? 'Ничего не найдено' : 'Пока пусто' }}</EmptyState>
      <template v-else>
        <div v-for="n in list" :key="n.id" class="list-tile">
          <TaskCheckbox v-if="n.is_task" :checked="isDone(n)" @change="(v) => store.updateNote(n.id, { status: v ? 'done' : 'todo' })" />
          <AppIcon v-else name="sticky_note_2_outlined" color="var(--seed)" />
          <button type="button" class="grow tile-main" @click="ui.sheet(NoteSheet, { existing: n })">
            <span class="body-large" :class="{ struck: isDone(n) }">{{ n.title || n.text }}</span>
            <span class="sub clamp" :class="{ 'danger-text': overdue(n) }">{{ subtitle(n) }}</span>
          </button>
          <PriorityDot v-if="n.is_task" :priority="n.priority" />
        </div>
      </template>
    </div>
  </ScreenPage>
  <FabButton label="Новая заметка" @click="ui.sheet(NoteSheet)" />
</template>

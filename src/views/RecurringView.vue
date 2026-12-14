<!-- recurring_tasks_screen.dart. -->
<script setup lang="ts">
import AppIcon from '../components/base/AppIcon.vue';
import EmptyState from '../components/base/EmptyState.vue';
import FabButton from '../components/base/FabButton.vue';
import IconButton from '../components/base/IconButton.vue';
import PriorityDot from '../components/base/PriorityDot.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import RuleDialog from '../components/overlays/RuleDialog.vue';
import { ruleSubtitle } from '../composables/recurrence';
import { useNotesStore } from '../stores/notes';
import { useUiStore } from '../stores/ui';
import type { RecurringTask } from '../types';

const notes = useNotesStore();
const ui = useUiStore();

async function remove(r: RecurringTask): Promise<void> {
  const yes = await ui.confirm({
    title: 'Удалить повторяющуюся задачу?',
    text: `«${r.title || r.text}» перестанет появляться в календаре.`,
    ok: 'Удалить',
  });
  if (yes) await notes.deleteRecurringTask(r.id);
}
</script>

<template>
  <ScreenPage title="Повторяющиеся задачи" back>
    <div class="with-fab">
      <template v-if="notes.recurringTasks.length">
        <div v-for="r in notes.recurringTasks" :key="r.id" class="list-tile">
          <PriorityDot v-if="r.priority" :priority="r.priority" />
          <AppIcon v-else name="repeat_rounded" color="var(--seed)" />
          <button type="button" class="grow tile-main" @click="ui.dialog(RuleDialog, { existing: r })">
            <span class="body-large">{{ r.title || r.text }}</span>
            <span class="sub">{{ ruleSubtitle(r) }}</span>
          </button>
          <IconButton icon="delete_outline" label="Удалить" @click="remove(r)" />
        </div>
      </template>
      <EmptyState v-else>Пока нет повторяющихся задач</EmptyState>
    </div>
  </ScreenPage>
  <FabButton label="Новая повторяющаяся задача" @click="ui.dialog(RuleDialog)" />
</template>

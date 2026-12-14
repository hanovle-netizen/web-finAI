<!-- calendar_screen.dart. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../components/base/AppIcon.vue';
import CategoryBadge from '../components/base/CategoryBadge.vue';
import FabButton from '../components/base/FabButton.vue';
import IconButton from '../components/base/IconButton.vue';
import PriorityDot from '../components/base/PriorityDot.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import SectionTitle from '../components/base/SectionTitle.vue';
import TaskCheckbox from '../components/base/TaskCheckbox.vue';
import AmountText from '../components/AmountText.vue';
import LedgerSwitcher from '../components/LedgerSwitcher.vue';
import ListCard from '../components/ListCard.vue';
import MonthGrid from '../components/MonthGrid.vue';
import NoteCard from '../components/NoteCard.vue';
import NoteSheet from '../components/overlays/NoteSheet.vue';
import TransactionSheet from '../components/overlays/TransactionSheet.vue';
import { toneOf } from '../composables/labels';
import { planMatches, taskMatches } from '../composables/recurrence';
import { dateRu, fromIso, periodOf, sameDay, toIso, whole } from '../format';
import { useFinanceStore } from '../stores/finance';
import { useNotesStore } from '../stores/notes';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';
import type { RecurringPlan } from '../types';

const session = useSessionStore();
const finance = useFinanceStore();
const notesStore = useNotesStore();
const ui = useUiStore();
const router = useRouter();

const selected = ref(new Date());
const doneOpen = ref(false);

const dayTx = computed(() => finance.transactions.filter((t) => sameDay(fromIso(t.date), selected.value)));
const allNotes = computed(() => notesStore.notes.filter((n) => n.date && sameDay(fromIso(n.date), selected.value)));
const notes = computed(() => allNotes.value.filter((n) => !(n.is_task && n.status === 'done')));
const done = computed(() => allNotes.value.filter((n) => n.is_task && n.status === 'done'));
const plans = computed(() => finance.recurringPlans.filter((p) => planMatches(p, selected.value)));
const rules = computed(() => notesStore.recurringTasks.filter(
  (r) => taskMatches(r, selected.value) && !allNotes.value.some((n) => n.recurring_task_id === r.id)));
const empty = computed(() => !allNotes.value.length && !dayTx.value.length && !plans.value.length && !rules.value.length);

function events(day: Date): number {
  const iso = toIso(day);
  return (
    finance.transactions.filter((t) => t.date === iso).length +
    finance.recurringPlans.filter((p) => planMatches(p, day)).length +
    notesStore.notes.filter((n) => n.date === iso).length +
    notesStore.recurringTasks.filter((r) => taskMatches(r, day)).length
  );
}

function select(day: Date): void {
  selected.value = day;
  if (periodOf(day) !== session.period) void session.setPeriod(periodOf(day));
}

const categoryName = (p: RecurringPlan) => session.categoryById(p.category_id)?.name ?? '';
const recorded = (p: RecurringPlan) =>
  dayTx.value.some((t) => t.category_id === p.category_id && t.type === p.type && Math.abs(t.amount - p.amount) < 0.01);
const transactionCards = computed(() => dayTx.value.map((t) => ({ t, category: session.categoryById(t.category_id) })));

async function removePlan(p: RecurringPlan): Promise<void> {
  const yes = await ui.confirm({
    title: 'Удалить регулярный платёж?',
    text: `«${p.description || categoryName(p)}» — ${whole(p.amount)} ₽ каждое ${p.day_of_month} число. Он перестанет появляться в календаре и учитываться в плане.`,
    ok: 'Удалить',
  });
  if (yes) await finance.deleteRecurringPlan(p.id);
}

const recordPlan = (p: RecurringPlan) =>
  ui.sheet(TransactionSheet, { date: selected.value, type: p.type, amount: p.amount, categoryId: p.category_id, description: p.description });
</script>

<template>
  <ScreenPage title="Календарь">
    <template #actions>
      <IconButton icon="view_kanban_outlined" label="Доска задач" @click="router.push('/board')" />
      <IconButton icon="search_outlined" label="Все заметки" @click="router.push('/notes')" />
      <LedgerSwitcher />
    </template>
    <div class="calendar">
      <div class="card calendar-card">
        <MonthGrid :period="session.period" :selected="selected" :events="events" @select="select" @period="session.setPeriod($event)" />
      </div>
      <SectionTitle :title="dateRu(selected)">
        <button type="button" class="btn text" @click="ui.sheet(NoteSheet, { date: selected })"><AppIcon name="note_add_outlined" :size="18" />Заметка</button>
      </SectionTitle>
      <p v-if="empty" class="center pad-24">Ничего нет на этот день</p>

      <!-- Долгое нажатие на телефоне вызывает то же меню, что и правая кнопка мыши. -->
      <ListCard
        v-for="p in plans" :key="`plan${p.id}`" :title="`Ожидается: ${p.description || categoryName(p)}`"
        :subtitle="`Регулярный план · ${categoryName(p)}`" :style="{ background: `color-mix(in srgb, ${toneOf(p.type)} 8%, var(--card))` }"
        @contextmenu.prevent="removePlan(p)"
      >
        <template #leading><AppIcon name="repeat_rounded" color="var(--seed)" /></template>
        <AmountText :type="p.type" :amount="p.amount" />
        <IconButton v-if="!recorded(p)" icon="check_circle_outline" label="Подтвердить списание" @click="recordPlan(p)" />
      </ListCard>

      <ListCard
        v-for="r in rules" :key="`rule${r.id}`" :title="r.title || r.text" :subtitle="`Повторяющаяся задача · ${r.text}`"
        style="background: color-mix(in srgb, var(--seed) 6%, var(--card))"
      >
        <template #leading><TaskCheckbox :checked="false" @change="notesStore.materializeRecurringTask(r.id, toIso(selected))" /></template>
        <PriorityDot :priority="r.priority" />
      </ListCard>

      <NoteCard v-for="n in notes" :key="`note${n.id}`" :note="n" />

      <div v-if="done.length" class="card done-block">
        <button type="button" class="plain done-head" :aria-expanded="doneOpen" @click="doneOpen = !doneOpen">
          <span class="grow muted body-large">Выполнено · {{ done.length }}</span>
          <AppIcon name="expand_more_rounded" class="rotate" :class="{ open: doneOpen }" />
        </button>
        <template v-if="doneOpen"><NoteCard v-for="n in done" :key="`done${n.id}`" :note="n" /></template>
      </div>

      <ListCard
        v-for="{ t, category } in transactionCards" :key="`tx${t.id}`" tappable :title="category?.name ?? 'Без категории'"
        :subtitle="t.description" @click="ui.sheet(TransactionSheet, { existing: t })"
      >
        <template #leading><CategoryBadge :icon="category?.icon ?? 'money'" :color="category?.color ?? toneOf(t.type)" /></template>
        <AmountText :type="t.type" :amount="t.amount" />
      </ListCard>

      <template v-if="notesStore.undated.length">
        <div class="gap-20">
          <SectionTitle :title="`Без даты · ${notesStore.undated.length}`">
            <button type="button" class="btn text" @click="router.push('/notes')">Все заметки</button>
          </SectionTitle>
        </div>
        <NoteCard v-for="n in notesStore.undated" :key="`undated${n.id}`" :note="n" />
      </template>
    </div>
  </ScreenPage>
  <FabButton @click="ui.sheet(TransactionSheet, { date: selected })" />
</template>

<!-- history_screen.dart. -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../api';
import AmountText from '../components/AmountText.vue';
import AppIcon from '../components/base/AppIcon.vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import CategoryBadge from '../components/base/CategoryBadge.vue';
import EmptyState from '../components/base/EmptyState.vue';
import IconButton from '../components/base/IconButton.vue';
import PillToggle from '../components/base/PillToggle.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import SearchBox from '../components/base/SearchBox.vue';
import ListCard from '../components/ListCard.vue';
import DatePickerDialog from '../components/overlays/DatePickerDialog.vue';
import TransactionSheet from '../components/overlays/TransactionSheet.vue';
import { categoryGlyph } from '../composables/categoryIcons';
import { toneOf } from '../composables/labels';
import { dayTitle, fromIso, monthTitle, rangeTitle, toIso, whole } from '../format';
import { useFinanceStore } from '../stores/finance';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';
import type { Transaction, TxType } from '../types';

const TYPES: { value: TxType | null; label: string; color: string }[] = [
  { value: null, label: 'Все', color: 'var(--primary)' },
  { value: 'expense', label: 'Траты', color: 'var(--expense)' },
  { value: 'income', label: 'Доходы', color: 'var(--income)' },
];

const session = useSessionStore();
const finance = useFinanceStore();
const ui = useUiStore();
const route = useRoute();

const categoryId = ref<number | null>(Number(route.query.category) || null);
const projectId = Number(route.query.project) || null;
const type = ref<TxType | null>(null);
const query = ref('');
// Свой диапазон хранится здесь, чтобы не менять месяц на дашборде, бюджете и календаре.
const range = ref<[Date, Date] | null>(null);
const ranged = ref<Transaction[]>([]);
const loading = ref(false);

async function loadRange(): Promise<void> {
  const ledger_id = session.currentLedgerId;
  if (!range.value || ledger_id === null) return;
  const [from, to] = range.value;
  try {
    ranged.value = await api.transactions({ ledger_id, date_from: toIso(from), date_to: toIso(to) });
  } catch {
    ui.snackbar('Не удалось загрузить операции за этот период', true);
  }
  loading.value = false;
}
// После правки операции состояние перечитывается — перечитываем и свой диапазон.
watch(() => finance.transactions, () => void loadRange());

function chooseRange(): void {
  ui.dialog(DatePickerDialog, {
    initial: range.value?.[0] ?? new Date(),
    done: (from: Date) => {
      ui.snackbar('Теперь выбери конец периода');
      ui.dialog(DatePickerDialog, {
        initial: range.value?.[1] ?? new Date(),
        done: (to: Date) => {
          range.value = from <= to ? [from, to] : [to, from];
          ranged.value = [];
          loading.value = true;
          void loadRange();
        },
      });
    },
  });
}

const source = computed(() => (range.value ? ranged.value : finance.transactions));
const items = computed(() => {
  const q = query.value.trim().toLowerCase();
  return source.value
    .filter((t) =>
      (categoryId.value === null || t.category_id === categoryId.value) &&
      (projectId === null || t.project_id === projectId) &&
      (type.value === null || t.type === type.value) &&
      (!q || (t.description ?? '').toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
});

const days = computed(() => {
  const map = new Map<string, Transaction[]>();
  for (const t of items.value) map.set(t.date, [...(map.get(t.date) ?? []), t]);
  return [...map].map(([date, list]) => ({
    date,
    total: list.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0),
    rows: list.map((t) => ({ t, category: session.categoryById(t.category_id) })),
  }));
});

const inUse = computed(() =>
  [...new Set(source.value.map((t) => t.category_id))].map(session.categoryById).filter((c) => c !== undefined));
const title = computed(() =>
  projectId === null ? 'История' : `Проект: ${finance.projects.find((p) => p.id === projectId)?.name ?? ''}`);
const chipStyle = (selected: boolean, color = 'var(--seed)') => (selected ? { background: color, color: '#fff' } : undefined);
</script>

<template>
  <ScreenPage back>
    <template #title><span class="two-line"><span>{{ title }}</span><small>{{ range ? rangeTitle(...range) : monthTitle(session.period) }}</small></span></template>
    <template #actions>
      <IconButton v-if="range" icon="close" label="Сбросить диапазон" @click="range = null" />
      <IconButton icon="date_range_outlined" label="Произвольный период" :disabled="loading" @click="chooseRange" />
    </template>
    <div class="history">
      <div class="pad-x">
        <SearchBox v-model="query" hint="Поиск по комментарию" />
        <PillToggle v-model="type" :options="TYPES" />
      </div>
      <div class="chip-scroll">
        <button type="button" class="filter-chip" :style="chipStyle(categoryId === null)" @click="categoryId = null">Все категории</button>
        <button
          v-for="c in inUse" :key="c.id" type="button" class="filter-chip" :style="chipStyle(categoryId === c.id, c.color)"
          @click="categoryId = c.id"
        ><AppIcon :name="categoryGlyph(c.icon)" :size="16" />{{ c.name }}</button>
      </div>
      <hr />
      <EmptyState v-if="loading"><BaseSpinner /></EmptyState>
      <EmptyState v-else-if="!items.length">Ничего не найдено</EmptyState>
      <template v-else>
        <div v-for="day in days" :key="day.date" class="day-group">
          <div class="day-head">
            <b>{{ dayTitle(fromIso(day.date)) }}</b>
            <b :style="{ color: `var(--${day.total >= 0 ? 'income' : 'expense'})` }">{{ day.total >= 0 ? '+' : '' }}{{ whole(day.total) }} ₽</b>
          </div>
          <ListCard
            v-for="{ t, category } in day.rows" :key="t.id" tappable :title="category?.name ?? 'Без категории'"
            :subtitle="t.description" @click="ui.sheet(TransactionSheet, { existing: t })"
          >
            <template #leading><CategoryBadge :icon="category?.icon ?? 'money'" :color="category?.color ?? toneOf(t.type)" /></template>
            <AmountText :type="t.type" :amount="t.amount" />
          </ListCard>
        </div>
      </template>
    </div>
  </ScreenPage>
</template>

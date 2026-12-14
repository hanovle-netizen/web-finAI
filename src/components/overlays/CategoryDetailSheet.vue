<!-- Единственное место, где правятся регулярные платежи категории; открывается и из чата. -->
<script setup lang="ts">
import { computed } from 'vue';
import { whole } from '../../format';
import { useFinanceStore } from '../../stores/finance';
import { useUiStore } from '../../stores/ui';
import type { Category, RecurringPlan } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import CategoryBadge from '../base/CategoryBadge.vue';
import IconButton from '../base/IconButton.vue';
import RecurringPlanDialog from './RecurringPlanDialog.vue';

const props = defineProps<{ category: Category }>();
const finance = useFinanceStore();
const ui = useUiStore();
const plans = computed(() => finance.recurringPlans.filter((p) => p.category_id === props.category.id));

const edit = (existing?: RecurringPlan) => ui.dialog(RecurringPlanDialog, { category: props.category, existing });

async function remove(p: RecurringPlan): Promise<void> {
  const yes = await ui.confirm({
    title: 'Удалить регулярный платёж?',
    text: `«${p.description ?? props.category.name}» — ${whole(p.amount)} ₽ каждое ${p.day_of_month} число.`,
    ok: 'Удалить',
  });
  if (yes) await finance.deleteRecurringPlan(p.id);
}
</script>

<template>
  <div class="row gap"><CategoryBadge :icon="category.icon" :color="category.color" :size="32" /><span class="sheet-title">{{ category.name }}</span></div>
  <b>Регулярные платежи</b>
  <p v-if="!plans.length" class="muted">Пока нет регулярных платежей в этой категории</p>
  <div v-for="p in plans" :key="p.id" class="card list-card dense tappable" role="button" tabindex="0" @click="edit(p)">
    <div class="grow"><div>{{ p.description ?? category.name }}</div><div class="sub">Каждое {{ p.day_of_month }} число</div></div>
    <span>{{ whole(p.amount) }}₽</span>
    <IconButton icon="delete_outline" label="Удалить платёж" @click.stop="remove(p)" />
  </div>
  <button type="button" class="btn outlined wide" @click="edit()"><AppIcon name="add" :size="18" />Новый регулярный платёж</button>
</template>

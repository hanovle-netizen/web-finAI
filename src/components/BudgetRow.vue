<!-- Строка бюджета: план категории правится прямо в поле. -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { categoryGlyph } from '../composables/categoryIcons';
import { whole } from '../format';
import { useFinanceStore } from '../stores/finance';
import { useUiStore } from '../stores/ui';
import type { Budget, Category, RecurringPlan } from '../types';
import AppIcon from './base/AppIcon.vue';
import CategoryDetailSheet from './overlays/CategoryDetailSheet.vue';

const props = defineProps<{ category: Category; budget?: Budget; plans: RecurringPlan[] }>();
const finance = useFinanceStore();

const stored = computed(() => (props.budget && props.budget.planned_amount > 0 ? whole(props.budget.planned_amount) : ''));
// Набранное не затирается перерисовкой: поле меняется, только когда изменились данные.
const draft = ref(stored.value);
watch(stored, (value) => (draft.value = value));

const subtitle = computed(() => {
  if (!props.plans.length) return null;
  const total = props.plans.reduce((s, p) => s + p.amount, 0);
  const name = props.plans.length === 1 ? props.plans[0]!.description : `${props.plans.length} регулярных`;
  return `${name} · ${whole(total)}₽`;
});

function save(): void {
  const value = draft.value.trim();
  if (value === stored.value) return;
  // Пустое поле означает «убрать план».
  if (!value) {
    if (props.budget) void finance.deleteBudget(props.budget.id);
    return;
  }
  const amount = Number(value.replace(',', '.'));
  if (Number.isFinite(amount) && amount >= 0) void finance.upsertBudget(props.category.id, amount);
}
</script>

<template>
  <div class="card budget-row">
    <button type="button" class="plain budget-name" @click="useUiStore().sheet(CategoryDetailSheet, { category })">
      <AppIcon :name="categoryGlyph(category.icon)" :size="18" :color="category.color" />
      <span class="grow"><span>{{ category.name }}</span><small v-if="subtitle">{{ subtitle }}</small></span>
      <AppIcon v-if="plans.length" name="chevron_right_rounded" :size="18" class="muted" />
    </button>
    <label class="budget-input">
      <input
        v-model="draft" placeholder="0" inputmode="decimal" :aria-label="`План: ${category.name}`"
        @blur="save" @keydown.enter="($event.target as HTMLInputElement).blur()"
      />
      <span>₽</span>
    </label>
  </div>
</template>

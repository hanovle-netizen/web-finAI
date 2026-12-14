<!-- Перед удалением категории с данными — куда их перенести. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Category, CategoryUsage } from '../../types';
import SelectField from '../base/SelectField.vue';

const props = defineProps<{
  category: Category; usage: CategoryUsage; candidates: Category[]; done: (moveTo: number) => void; close: () => void;
}>();
const target = ref<number | null>(null);
const choices = computed(() => props.candidates.map((c) => ({ value: c.id as number | null, label: c.name })));
const parts = computed(() => [
  props.usage.transactions ? `операций: ${props.usage.transactions}` : '',
  props.usage.budgets ? `планов: ${props.usage.budgets}` : '',
  props.usage.recurring_plans ? `регулярных платежей: ${props.usage.recurring_plans}` : '',
].filter(Boolean).join(', '));

function move(): void {
  if (target.value === null) return;
  props.close();
  props.done(target.value);
}
</script>

<template>
  <h2 class="dialog-title">Удалить «{{ category.name }}»?</h2>
  <p class="dialog-text">В категории есть данные ({{ parts }}). Их нужно перенести в другую категорию — иначе деньги пропадут из отчётов.</p>
  <SelectField v-model="target" label="Перенести в" :choices="choices" />
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn filled danger" :disabled="target === null" @click="move">Перенести и удалить</button>
  </div>
</template>

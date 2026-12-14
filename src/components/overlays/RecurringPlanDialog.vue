<script setup lang="ts">
import { reactive } from 'vue';
import { whole } from '../../format';
import { useFinanceStore } from '../../stores/finance';
import type { Category, RecurringPlan } from '../../types';
import TextField from '../base/TextField.vue';

const props = defineProps<{ category: Category; existing?: RecurringPlan; close: () => void }>();
const finance = useFinanceStore();
const form = reactive({
  description: props.existing?.description ?? '',
  amount: props.existing ? whole(props.existing.amount) : '',
  day: String(props.existing?.day_of_month ?? 1),
});

async function submit(): Promise<void> {
  const amount = Number(form.amount.replace(',', '.'));
  const day = Number(form.day);
  if (!(amount > 0) || !Number.isInteger(day) || day < 1 || day > 31) return;
  const description = form.description.trim() || undefined;
  const ok = props.existing
    ? await finance.updateRecurringPlan(props.existing.id, { amount, day_of_month: day, description })
    : await finance.upsertRecurringPlan({ category_id: props.category.id, amount, day_of_month: day, description });
  if (ok) props.close();
}
</script>

<template>
  <h2 class="dialog-title">{{ existing ? 'Регулярный платёж' : 'Новый регулярный платёж' }}</h2>
  <TextField v-model="form.description" label="Название (например Netflix)" focus />
  <TextField v-model="form.amount" label="Сумма" suffix="₽" inputmode="decimal" />
  <TextField v-model="form.day" label="Число месяца (1-31)" inputmode="numeric" />
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn filled" @click="submit">{{ existing ? 'Сохранить' : 'Добавить' }}</button>
  </div>
</template>

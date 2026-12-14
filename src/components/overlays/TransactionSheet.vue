<!-- Добавление и правка операции — widgets/add_transaction_sheet.dart. -->
<script setup lang="ts">
import { computed, reactive } from 'vue';
import { categoryGlyph } from '../../composables/categoryIcons';
import { dateRu, fromIso, toIso, whole } from '../../format';
import { useFinanceStore } from '../../stores/finance';
import { useSessionStore } from '../../stores/session';
import { useUiStore } from '../../stores/ui';
import type { Transaction, TxType } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import BaseSpinner from '../base/BaseSpinner.vue';
import PickerField from '../base/PickerField.vue';
import SelectField from '../base/SelectField.vue';
import TextField from '../base/TextField.vue';
import TypeToggle from '../base/TypeToggle.vue';
import DatePickerDialog from './DatePickerDialog.vue';

const props = defineProps<{
  existing?: Transaction; date?: Date; type?: TxType; amount?: number; categoryId?: number;
  description?: string | null; close: () => void;
}>();

const session = useSessionStore();
const finance = useFinanceStore();
const ui = useUiStore();
const existing = props.existing;

const form = reactive({
  type: (existing?.type ?? props.type ?? 'expense') as TxType,
  amount: existing ? whole(existing.amount) : props.amount !== undefined ? whole(props.amount) : '',
  description: existing?.description ?? props.description ?? '',
  categoryId: existing?.category_id ?? props.categoryId ?? null,
  projectId: existing?.project_id ?? null,
  date: existing ? fromIso(existing.date) : (props.date ?? new Date()),
  saving: false,
  error: null as string | null,
});

const categories = computed(() => session.categories.filter((c) => c.type === form.type));
const category = computed(() => categories.value.find((c) => c.id === form.categoryId) ?? categories.value[0]);
const categoryChoices = computed(() =>
  categories.value.map((c) => ({ value: c.id, label: c.name, icon: categoryGlyph(c.icon), color: c.color })));
const projectChoices = computed(() => [
  { value: null as number | null, label: 'Без проекта' },
  ...finance.projects.map((p) => ({ value: p.id as number | null, label: p.name })),
]);

function finish(ok: boolean, fallback: string): void {
  form.saving = false;
  // Ошибка видна прямо в шторке: введённое не должно пропасть.
  if (ok) props.close();
  else form.error = session.lastFailure ?? fallback;
}

async function save(): Promise<void> {
  const amount = Number(form.amount.replace(',', '.'));
  if (!(amount > 0) || !category.value) return;
  form.saving = true;
  form.error = null;
  const common = {
    amount,
    category_id: category.value.id,
    project_id: form.projectId,
    date: toIso(form.date),
    description: form.description.trim() || null,
  };
  const ok = existing
    ? await finance.updateTransaction(existing.id, common)
    : await finance.addTransaction({ ...common, type: form.type }, false);
  finish(ok, 'Не удалось сохранить');
}

async function remove(item: Transaction): Promise<void> {
  const yes = await ui.confirm({
    title: 'Удалить операцию?',
    text: `${item.type === 'income' ? 'Доход' : 'Трата'} ${whole(item.amount)} ₽. Отменить будет нельзя.`,
    ok: 'Удалить',
  });
  if (!yes) return;
  form.saving = true;
  finish(await finance.deleteTransaction(item.id), 'Не удалось удалить');
}

const pickDay = () => ui.dialog(DatePickerDialog, { initial: form.date, done: (d: Date) => (form.date = d) });
</script>

<template>
  <!-- Тип операции после создания не меняется: категория перестала бы подходить. -->
  <TypeToggle v-model="form.type" :disabled="!!existing" />
  <TextField v-model="form.amount" label="Сумма" suffix="₽" inputmode="decimal" focus />
  <SelectField label="Категория" :choices="categoryChoices" :model-value="category?.id ?? -1" @update:model-value="form.categoryId = $event" />
  <SelectField v-if="finance.projects.length" v-model="form.projectId" label="Проект (необязательно)" :choices="projectChoices" />
  <TextField v-model="form.description" label="Комментарий (необязательно)" />
  <PickerField label="Дата" @pick="pickDay">{{ dateRu(form.date) }}</PickerField>
  <p v-if="form.error" class="error-text">{{ form.error }}</p>
  <button type="button" class="btn filled wide" :disabled="form.saving" @click="save">
    <BaseSpinner v-if="form.saving" :size="20" /><template v-else>Сохранить</template>
  </button>
  <button v-if="existing" type="button" class="btn outlined wide danger-text" :disabled="form.saving" @click="remove(existing)">
    <AppIcon name="delete_outline" :size="18" />Удалить операцию
  </button>
</template>

<!-- Создание и правка категории: название, значок, цвет. -->
<script setup lang="ts">
import { computed, reactive } from 'vue';
import { api } from '../../api';
import { CATEGORY_ICONS } from '../../composables/categoryIcons';
import { messageOf, useSessionStore } from '../../stores/session';
import { useUiStore } from '../../stores/ui';
import type { Category, CategoryUsage, TxType } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import BaseSpinner from '../base/BaseSpinner.vue';
import TextField from '../base/TextField.vue';
import TypeToggle from '../base/TypeToggle.vue';
import MoveCategoryDialog from './MoveCategoryDialog.vue';

const COLORS = [
  '#6C5CE7', '#00B894', '#E17055', '#0984E3', '#D63031', '#FD79A8',
  '#FDCB6E', '#A29BFE', '#00CEC9', '#636E72', '#B2BEC3', '#E84393',
];

const props = defineProps<{ category?: Category; close: () => void }>();
const session = useSessionStore();
const ui = useUiStore();
const category = props.category;

const form = reactive({
  name: category?.name ?? '',
  icon: category?.icon ?? 'receipt',
  color: category?.color ?? '#6C5CE7',
  type: (category?.type ?? 'expense') as TxType,
  saving: false,
});
const swatches = computed(() => (COLORS.includes(form.color) ? COLORS : [...COLORS, form.color]));

async function save(): Promise<void> {
  const name = form.name.trim();
  if (!name) return;
  form.saving = true;
  const data = { name, icon: form.icon, color: form.color };
  const ok = category ? await session.updateCategory(category.id, data) : await session.createCategory({ ...data, type: form.type });
  form.saving = false;
  if (ok) props.close();
}

async function remove(item: Category): Promise<void> {
  let usage: CategoryUsage;
  try {
    usage = await api.categoryUsage(item.id);
  } catch (e) {
    ui.snackbar(messageOf(e), true);
    return;
  }
  const finish = async (moveTo?: number) => {
    if (await session.deleteCategory(item.id, moveTo)) props.close();
  };
  if (usage.transactions + usage.budgets + usage.recurring_plans > 0) {
    const candidates = session.categories.filter((c) => c.type === item.type && c.id !== item.id);
    if (!candidates.length) ui.snackbar('Некуда переносить: нет другой категории того же типа', true);
    else ui.dialog(MoveCategoryDialog, { category: item, usage, candidates, done: (id: number) => void finish(id) });
    return;
  }
  const yes = await ui.confirm({
    title: `Удалить «${item.name}»?`,
    text: 'В категории нет операций, планов и регулярных платежей.',
    ok: 'Удалить',
  });
  if (yes) await finish();
}
</script>

<template>
  <h2 class="dialog-title">{{ category ? 'Категория' : 'Новая категория' }}</h2>
  <TextField v-model="form.name" label="Название" :focus="!category" />
  <TypeToggle v-if="!category" v-model="form.type" />
  <b>Иконка</b>
  <div class="icon-grid">
    <button
      v-for="([glyph, label], key) in CATEGORY_ICONS" :key="key" type="button" class="icon-choice" :title="label"
      :aria-label="label" :aria-pressed="form.icon === key"
      :style="form.icon === key ? `border:2px solid ${form.color};color:${form.color};background:color-mix(in srgb, ${form.color} 15%, transparent)` : ''"
      @click="form.icon = String(key)"
    ><AppIcon :name="glyph" :size="20" /></button>
  </div>
  <b>Цвет</b>
  <div class="swatches">
    <button
      v-for="hex in swatches" :key="hex" type="button" class="swatch" :class="{ on: form.color === hex }"
      :style="{ background: hex }" :aria-label="hex" @click="form.color = hex"
    ><AppIcon v-if="form.color === hex" name="check" :size="18" /></button>
    <label class="swatch custom" title="Свой цвет">
      <AppIcon name="add" :size="18" />
      <input type="color" :value="form.color" aria-label="Свой цвет" @change="form.color = ($event.target as HTMLInputElement).value.toUpperCase()" />
    </label>
  </div>
  <button type="button" class="btn filled wide" :disabled="form.saving" @click="save">
    <BaseSpinner v-if="form.saving" :size="20" /><template v-else>{{ category ? 'Сохранить' : 'Создать' }}</template>
  </button>
  <button v-if="category && !category.is_default" type="button" class="btn outlined wide danger-text" :disabled="form.saving" @click="remove(category)">
    <AppIcon name="delete_outline" :size="18" />Удалить категорию
  </button>
</template>

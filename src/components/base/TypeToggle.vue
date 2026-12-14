<script setup lang="ts">
import type { TxType } from '../../types';
import PillToggle from './PillToggle.vue';

defineProps<{ modelValue: TxType; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: TxType] }>();

const options: { value: TxType; label: string; color: string }[] = [
  { value: 'expense', label: 'Трата', color: 'var(--expense)' },
  { value: 'income', label: 'Доход', color: 'var(--income)' },
];
</script>

<template>
  <PillToggle :options="options" :model-value="modelValue" :disabled="disabled" @update:model-value="emit('update:modelValue', $event)" />
</template>

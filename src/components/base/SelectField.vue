<!-- Выпадающий список: значение выбирается в меню под полем. -->
<script setup lang="ts" generic="T">
import { computed } from 'vue';
import { useUiStore } from '../../stores/ui';
import MenuList from '../overlays/MenuList.vue';
import AppIcon from './AppIcon.vue';
import PickerField from './PickerField.vue';

export interface Choice<V> { value: V; label: string; icon?: string; color?: string }

const props = defineProps<{ label: string; choices: Choice<T>[]; modelValue: T }>();
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const selected = computed(() => props.choices.find((c) => c.value === props.modelValue));

function open(event: MouseEvent): void {
  const anchor = (event.currentTarget as HTMLElement).closest('.field') as HTMLElement;
  useUiStore().menu(anchor, MenuList, {
    variant: 'select',
    items: props.choices.map((c) => ({
      label: c.label, icon: c.icon, color: c.color, selected: c.value === props.modelValue,
      action: () => emit('update:modelValue', c.value),
    })),
  });
}
</script>

<template>
  <PickerField :label="label" @pick="open">
    <span class="row">
      <template v-if="selected">
        <AppIcon v-if="selected.icon" :name="selected.icon" :size="18" :color="selected.color" />
        <span>{{ selected.label }}</span>
      </template>
    </span>
    <template #trailing><AppIcon name="arrow_drop_down" /></template>
  </PickerField>
</template>

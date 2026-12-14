<script setup lang="ts">
import AppIcon from '../base/AppIcon.vue';

export interface MenuItem {
  label: string;
  action: () => void;
  icon?: string;
  color?: string;
  selected?: boolean;
  checked?: boolean;
  divider?: boolean;
}

const props = defineProps<{ items: MenuItem[]; close: () => void; variant?: 'select' | 'sheet' }>();

function pick(item: MenuItem): void {
  props.close();
  item.action();
}
</script>

<template>
  <template v-for="(item, i) in items" :key="i">
    <hr v-if="item.divider" />
    <button type="button" class="menu-item" :class="{ selected: item.selected }" @click="pick(item)">
      <span v-if="variant === 'select'" class="row">
        <AppIcon v-if="item.icon" :name="item.icon" :size="18" :color="item.color" /><span>{{ item.label }}</span>
      </span>
      <template v-else-if="variant === 'sheet'"><AppIcon v-if="item.icon" :name="item.icon" />{{ item.label }}</template>
      <template v-else>
        <AppIcon v-if="item.icon" :name="item.icon" :size="18" />
        <span class="grow">{{ item.label }}</span>
        <AppIcon v-if="item.checked" name="check" :size="18" />
      </template>
    </button>
  </template>
</template>

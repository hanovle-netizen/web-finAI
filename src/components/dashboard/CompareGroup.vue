<script setup lang="ts">
import { computed } from 'vue';
import { money } from '../../format';
import type { SpendingCategoryCompare } from '../../types';
import CategoryBadge from '../base/CategoryBadge.vue';

const props = defineProps<{ title: string; items: SpendingCategoryCompare[]; good?: boolean }>();
const tone = computed(() => (props.good ? 'var(--income)' : 'var(--expense)'));
</script>

<template>
  <div class="tonal group">
    <h3>{{ title }}</h3>
    <div v-for="c in items" :key="c.category_id" class="compare-row">
      <CategoryBadge :icon="c.icon" :color="c.color" />
      <div class="grow"><div class="body-large medium">{{ c.category_name }}</div><div class="sub">В среднем {{ money(c.average) }}</div></div>
      <div class="end">
        <div class="body-large semibold">{{ money(c.actual) }}</div>
        <span class="delta" :style="{ color: tone, background: `color-mix(in srgb, ${tone} 18%, transparent)` }">{{ good ? '↓' : '↑' }} {{ money(Math.abs(c.diff)) }}</span>
      </div>
    </div>
  </div>
</template>

<!-- Кольцо: внутренний радиус 42, толщина 34, зазор 2. -->
<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ slices: { value: number; color: string }[] }>();
const length = 2 * Math.PI * 59;

const arcs = computed(() => {
  const total = props.slices.reduce((s, x) => s + x.value, 0);
  const gap = props.slices.length > 1 ? 2 : 0;
  let offset = 0;
  return props.slices.map((slice) => {
    const part = total ? (slice.value / total) * length : 0;
    const arc = { color: slice.color, dash: `${Math.max(0, part - gap)} ${length}`, offset: -offset };
    offset += part;
    return arc;
  });
});
</script>

<template>
  <svg width="160" height="160" viewBox="0 0 160 160">
    <circle
      v-for="(a, i) in arcs" :key="i" cx="80" cy="80" r="59" fill="none" :stroke="a.color" stroke-width="34"
      :stroke-dasharray="a.dash" :stroke-dashoffset="a.offset"
    />
  </svg>
</template>

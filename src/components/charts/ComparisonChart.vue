<!-- Траты этого месяца нарастающим итогом против среднего за прошлые. -->
<script setup lang="ts">
import { computed } from 'vue';
import { money } from '../../format';
import LineChart, { type Line } from './LineChart.vue';

const props = defineProps<{ current: number[]; average: number[]; day: number; days: number; accent: string }>();

const top = computed(() => Math.max(0, ...props.current, ...props.average));
const lines = computed<Line[]>(() => [
  { values: props.average, color: 'var(--muted-line)', width: 2, dash: '6 5' },
  { values: props.current, color: props.accent, width: 3, marker: 'ring' },
]);
const axis = computed(() =>
  [...new Set([1, props.day, props.days])].map((d) => ({ index: d - 1, label: String(d), strong: d === props.day })));
const tooltip = (i: number): [string, string] => [`${i + 1} числа`, money(props.current[i] ?? props.average[i] ?? 0)];
</script>

<template>
  <LineChart :height="180" :count="days" :min="0" :max="top > 0 ? top * 1.1 : 1" :lines="lines" :axis="axis" :tooltip="tooltip" />
</template>

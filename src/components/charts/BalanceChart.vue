<script setup lang="ts">
import { computed } from 'vue';
import { fromIso, money, pad } from '../../format';
import LineChart, { type Line } from './LineChart.vue';

const props = defineProps<{ points: { date: string; balance: number }[] }>();

const shortDay = (iso: string) => `${fromIso(iso).getDate()}.${pad(fromIso(iso).getMonth() + 1)}`;

const chart = computed(() => {
  const points = props.points;
  const values = points.map((p) => p.balance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const gap = max - min > 0 ? (max - min) * 0.2 : Math.abs(min) * 0.1 + 500;
  const ticks = points.length <= 1 ? 1 : points.length <= 6 ? points.length : 5;
  const indices = Array.from({ length: ticks }, (_, t) => (ticks === 1 ? 0 : Math.round((t * (points.length - 1)) / (ticks - 1))));
  return {
    min: min - gap,
    max: max + gap,
    zero: min < 0 && max > 0,
    lines: [{ values, color: 'var(--primary)', width: 2, fill: true, marker: 'dot' }] as Line[],
    axis: indices.map((i) => ({ index: i, label: shortDay(points[i]!.date) })),
  };
});

const tooltip = (i: number): [string, string] => [shortDay(props.points[i]!.date), money(props.points[i]!.balance)];
</script>

<template>
  <div v-if="!points.length" class="center" style="height: 200px">Нет данных</div>
  <LineChart v-else :height="200" :count="points.length" :grid="3" v-bind="chart" :tooltip="tooltip" />
</template>

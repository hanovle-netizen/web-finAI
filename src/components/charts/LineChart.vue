<!-- График на SVG вместо fl_chart: линии, заливка, подписи оси и подсказка под пальцем. -->
<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { useChartWidth } from '../../composables/chartWidth';

export interface Line { values: number[]; color: string; width: number; dash?: string; fill?: boolean; marker?: 'dot' | 'ring' }
export interface Tick { index: number; label: string; strong?: boolean }

const props = defineProps<{
  height: number; count: number; min: number; max: number; lines: Line[]; axis: Tick[];
  grid?: number; zero?: boolean; tooltip: (index: number) => [string, string];
}>();

const gradient = `fill-${useId()}`;
const w = useChartWidth();
const plot = computed(() => props.height - 24);
const x = (i: number) => (props.count <= 1 ? w.value / 2 : 6 + (i * (w.value - 12)) / (props.count - 1));
const y = (v: number) => plot.value - ((v - props.min) / (props.max - props.min || 1)) * plot.value;
const path = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');

const drawn = computed(() =>
  props.lines.filter((l) => l.values.length).map((line) => {
    const last = line.values.length - 1;
    return {
      ...line,
      d: path(line.values),
      area: `${path(line.values)}L${x(last)} ${plot.value}L${x(0)} ${plot.value}Z`,
      end: { x: x(last), y: y(line.values[last] as number) },
    };
  }));

const hover = ref<number | null>(null);
function point(e: PointerEvent): void {
  const box = (e.currentTarget as Element).getBoundingClientRect();
  const i = Math.round(((e.clientX - box.left - 6) / (w.value - 12)) * (props.count - 1));
  hover.value = Math.min(props.count - 1, Math.max(0, i));
}
const tip = computed(() => (hover.value === null ? null : props.tooltip(hover.value)));
</script>

<template>
  <div class="chart" :style="{ height: `${height}px` }">
    <svg :width="w" :height="height" :viewBox="`0 0 ${w} ${height}`" @pointermove="point" @pointerdown="point" @pointerleave="hover = null">
      <defs>
        <linearGradient :id="gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--primary)" stop-opacity="0.22" />
          <stop offset="1" stop-color="var(--primary)" stop-opacity="0" />
        </linearGradient>
      </defs>
      <template v-if="grid">
        <line v-for="i in grid + 1" :key="i" x1="0" :x2="w" :y1="(plot * (i - 1)) / grid" :y2="(plot * (i - 1)) / grid" class="grid-line" />
      </template>
      <line v-if="zero" x1="0" :x2="w" :y1="y(0)" :y2="y(0)" class="zero-line" />
      <template v-for="(line, i) in drawn" :key="i">
        <path v-if="line.fill" :d="line.area" :fill="`url(#${gradient})`" />
        <path :d="line.d" fill="none" :stroke="line.color" :stroke-width="line.width" :stroke-dasharray="line.dash" stroke-linejoin="round" stroke-linecap="round" />
        <circle
          v-if="line.marker" :cx="line.end.x" :cy="line.end.y" :r="line.marker === 'ring' ? 5 : 4"
          :fill="line.marker === 'ring' ? 'var(--surface)' : line.color"
          :stroke="line.marker === 'ring' ? line.color : 'var(--surface)'" :stroke-width="line.marker === 'ring' ? 3 : 2"
        />
      </template>
      <text
        v-for="tick in axis" :key="tick.index" :x="Math.min(w - 12, Math.max(12, x(tick.index)))" :y="height - 6"
        :class="['axis', { strong: tick.strong }]" text-anchor="middle"
      >{{ tick.label }}</text>
      <line v-if="hover !== null" :x1="x(hover)" :x2="x(hover)" y1="0" :y2="plot" class="cursor-line" />
    </svg>
    <div v-if="tip && hover !== null" class="tooltip" :style="{ left: `${Math.min(w - 50, Math.max(50, x(hover)))}px` }">
      <div>{{ tip[0] }}</div><div>{{ tip[1] }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { CategoryStat } from '../../types';
import DonutChart from '../charts/DonutChart.vue';

const props = defineProps<{ stats: CategoryStat[] }>();
const router = useRouter();
const sorted = computed(() => [...props.stats].sort((a, b) => b.actual - a.actual));
const total = computed(() => sorted.value.reduce((s, c) => s + c.actual, 0));
const slices = computed(() => sorted.value.map((s) => ({ value: s.actual, color: s.color })));
const share = (value: number) => (total.value > 0 ? ((value / total.value) * 100).toFixed(0) : '0');
</script>

<template>
  <div class="pie">
    <DonutChart :slices="slices" />
    <div class="legend">
      <button v-for="s in sorted.slice(0, 6)" :key="s.category_id" type="button" class="plain legend-row" @click="router.push(`/history?category=${s.category_id}`)">
        <i :style="{ background: s.color }"></i>
        <span class="grow ellipsis">{{ s.category_name }}</span>
        <small>{{ share(s.actual) }}%</small>
      </button>
    </div>
  </div>
</template>

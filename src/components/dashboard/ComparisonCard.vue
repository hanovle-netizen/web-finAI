<!-- spending_comparison.dart: траты против среднего за прошлые месяцы. -->
<script setup lang="ts">
import { computed } from 'vue';
import { money } from '../../format';
import type { SpendingComparison } from '../../types';
import ComparisonChart from '../charts/ComparisonChart.vue';
import CompareGroup from './CompareGroup.vue';

const props = defineProps<{ data: SpendingComparison }>();
const below = computed(() => props.data.diff <= 0);
const accent = computed(() => (below.value ? 'var(--income)' : 'var(--expense)'));
const monthsWord = computed(() => {
  const n = props.data.months_compared;
  return n === 1 ? 'предыдущий месяц' : n < 5 ? 'предыдущих месяца' : 'предыдущих месяцев';
});
</script>

<template>
  <section class="comparison">
    <div class="title-medium center">{{ below ? 'Траты ниже среднего' : 'Траты выше среднего' }}</div>
    <div class="headline-large center">на {{ money(Math.abs(data.diff)) }}</div>
    <ComparisonChart :current="data.current_cumulative" :average="data.average_cumulative" :day="data.day" :days="data.days_in_month" :accent="accent" />
    <div class="two">
      <div class="tonal tile"><b :style="{ color: accent }">{{ money(data.spent_to_date) }}</b><span>{{ `Траты\nк ${data.day} числа` }}</span></div>
      <div class="tonal tile"><b>{{ money(data.average_to_date) }}</b><span>{{ 'Средние траты\nк этому дню' }}</span></div>
    </div>
    <CompareGroup v-if="data.below.length" title="Здесь траты ниже среднего" :items="data.below" good />
    <CompareGroup v-if="data.above.length" title="Здесь траты выше среднего" :items="data.above" />
    <div class="footnote center">Среднее — за {{ data.months_compared }} {{ monthsWord }} до этого</div>
  </section>
</template>

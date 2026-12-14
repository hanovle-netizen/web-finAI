<!-- Доход и расход за квартал или год, считая от выбранного месяца. -->
<script setup lang="ts">
import { ref, watch } from 'vue';
import { api } from '../../api';
import { money, shiftPeriod } from '../../format';
import { useSessionStore } from '../../stores/session';
import BaseSpinner from '../base/BaseSpinner.vue';
import SectionTitle from '../base/SectionTitle.vue';
import SegmentedControl from '../base/SegmentedControl.vue';
import StatCard from '../base/StatCard.vue';

type Range = 'none' | 'quarter' | 'year';
const RANGES: { value: Range; label: string }[] = [{ value: 'none', label: '—' }, { value: 'quarter', label: 'Кв.' }, { value: 'year', label: 'Год' }];

const session = useSessionStore();
const range = ref<Range>('none');
const loading = ref(false);
const income = ref(0);
const expense = ref(0);
let latest = 0;

watch([range, () => session.currentLedgerId, () => session.period], async ([selected, ledgerId, period]) => {
  const request = ++latest;
  if (selected === 'none' || ledgerId === null) return;
  loading.value = true;
  const months = Array.from({ length: selected === 'quarter' ? 3 : 12 }, (_, i) => shiftPeriod(period, -i));
  let totals: [number, number] = [0, 0];
  try {
    const all = await Promise.all(months.map((m) => api.summary(ledgerId, m)));
    totals = all.reduce<[number, number]>((t, s) => [t[0] + s.total_income, t[1] + s.total_expense], [0, 0]);
  } catch {
    // Вспомогательный блок: из-за него не стоит ронять дашборд.
  }
  // Пока считали, выбор могли поменять — опоздавший ответ не нужен.
  if (request !== latest) return;
  [income.value, expense.value] = totals;
  loading.value = false;
});
</script>

<template>
  <SectionTitle title="За более широкий период">
    <SegmentedControl v-model="range" :items="RANGES" :check="false" />
  </SectionTitle>
  <template v-if="range !== 'none'">
    <div v-if="loading" class="center pad"><BaseSpinner /></div>
    <div v-else class="two gap-top">
      <StatCard :label="`Доход за ${range === 'quarter' ? 'квартал' : 'год'}`" :value="money(income)" color="var(--income)" icon="trending_up_rounded" />
      <StatCard :label="`Расход за ${range === 'quarter' ? 'квартал' : 'год'}`" :value="money(expense)" color="var(--expense)" icon="trending_down_rounded" />
    </div>
  </template>
</template>

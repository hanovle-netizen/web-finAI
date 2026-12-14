<script setup lang="ts">
import { monthTitle, shiftPeriod } from '../format';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';
import IconButton from './base/IconButton.vue';
import MonthPickerSheet from './overlays/MonthPickerSheet.vue';

const session = useSessionStore();
const pick = () =>
  useUiStore().sheet(MonthPickerSheet, { period: session.period, done: (p: string) => void session.setPeriod(p) });
</script>

<template>
  <div class="period">
    <IconButton icon="chevron_left" label="Предыдущий месяц" @click="session.setPeriod(shiftPeriod(session.period, -1))" />
    <button type="button" class="period-label" @click="pick">{{ monthTitle(session.period) }}</button>
    <IconButton icon="chevron_right" label="Следующий месяц" @click="session.setPeriod(shiftPeriod(session.period, 1))" />
  </div>
</template>

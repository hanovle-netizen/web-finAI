<!-- Месячная сетка, как TableCalendar: неделя с воскресенья. -->
<script setup lang="ts">
import { computed } from 'vue';
import { daysInMonth, fromIso, monthTitle, periodOf, sameDay, shiftPeriod, toIso } from '../format';
import AppIcon from './base/AppIcon.vue';

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const props = defineProps<{ period: string; selected: Date; events?: (day: Date) => number }>();
const emit = defineEmits<{ select: [day: Date]; period: [period: string] }>();

const cells = computed(() => {
  const first = fromIso(`${props.period}-01`);
  const weeks = Math.ceil((first.getDay() + daysInMonth(first)) / 7);
  const today = new Date();
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const day = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + i);
    return {
      day,
      key: toIso(day),
      dots: Math.min(4, props.events?.(day) ?? 0),
      classes: {
        outside: periodOf(day) !== props.period,
        weekend: day.getDay() === 0 || day.getDay() === 6,
        today: sameDay(day, today),
        selected: sameDay(day, props.selected),
      },
    };
  });
});

const move = (delta: number) => emit('period', shiftPeriod(props.period, delta));

let startX: number | null = null;
const touchStart = (e: TouchEvent) => (startX = e.touches[0]?.clientX ?? null);
function touchEnd(e: TouchEvent): void {
  const dx = (e.changedTouches[0]?.clientX ?? 0) - (startX ?? 0);
  if (startX !== null && Math.abs(dx) > 60) move(dx < 0 ? 1 : -1);
  startX = null;
}
</script>

<template>
  <div class="month" @touchstart.passive="touchStart" @touchend="touchEnd">
    <div class="month-head">
      <button type="button" class="icon-btn" aria-label="Предыдущий месяц" @click="move(-1)"><AppIcon name="chevron_left" /></button>
      <span>{{ monthTitle(period) }}</span>
      <button type="button" class="icon-btn" aria-label="Следующий месяц" @click="move(1)"><AppIcon name="chevron_right" /></button>
    </div>
    <div class="weekdays">
      <span v-for="(w, i) in WEEKDAYS" :key="w" :class="{ weekend: i === 0 || i === 6 }">{{ w }}</span>
    </div>
    <div class="days">
      <button v-for="c in cells" :key="c.key" type="button" class="day" :class="c.classes" @click="emit('select', c.day)">
        <span>{{ c.day.getDate() }}</span>
        <i v-if="c.dots" class="dots"><b v-for="n in c.dots" :key="n"></b></i>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { pad, periodOf } from '../../format';
import AppIcon from '../base/AppIcon.vue';

const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];

const props = defineProps<{ period: string; done: (period: string) => void; close: () => void }>();
const year = ref(Number(props.period.slice(0, 4)));
const now = periodOf(new Date());

const value = (i: number) => `${year.value}-${pad(i + 1)}`;
function pick(i: number): void {
  props.close();
  props.done(value(i));
}
</script>

<template>
  <div class="year-row">
    <button type="button" class="icon-btn" aria-label="Предыдущий год" @click="year--"><AppIcon name="chevron_left" /></button>
    <span class="title-large">{{ year }}</span>
    <button type="button" class="icon-btn" aria-label="Следующий год" @click="year++"><AppIcon name="chevron_right" /></button>
  </div>
  <div class="month-cells">
    <button
      v-for="(label, i) in MONTHS" :key="label" type="button" class="month-cell"
      :class="{ selected: value(i) === period, current: value(i) !== period && value(i) === now }" @click="pick(i)"
    >{{ label }}</button>
  </div>
</template>

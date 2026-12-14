<script setup lang="ts">
import { ref } from 'vue';
import { periodOf } from '../../format';
import MonthGrid from '../MonthGrid.vue';

const props = defineProps<{ initial: Date; done: (day: Date) => void; close: () => void }>();
const selected = ref(props.initial);
const period = ref(periodOf(props.initial));

function select(day: Date): void {
  selected.value = day;
  period.value = periodOf(day);
}
function ok(): void {
  props.close();
  props.done(selected.value);
}
</script>

<template>
  <p class="dialog-label">Выберите дату</p>
  <MonthGrid :period="period" :selected="selected" @select="select" @period="period = $event" />
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn text" @click="ok">ОК</button>
  </div>
</template>

<script setup lang="ts">
import { pad } from '../../format';

const props = defineProps<{ initial: string | null; done: (time: string) => void; close: () => void }>();
const now = new Date();
let [hour, minute] = (props.initial ?? `${pad(now.getHours())}:${pad(now.getMinutes())}`).split(':').map(Number) as [number, number];

const clamp = (e: Event, max: number) => Math.min(max, Math.max(0, Number((e.target as HTMLInputElement).value) || 0));

function ok(): void {
  props.close();
  props.done(`${pad(hour)}:${pad(minute)}`);
}
</script>

<template>
  <p class="dialog-label">Укажите время</p>
  <div class="time-row">
    <input class="time-part" type="number" min="0" max="23" :value="pad(hour)" aria-label="Часы" @input="hour = clamp($event, 23)" />
    <span>:</span>
    <input class="time-part" type="number" min="0" max="59" :value="pad(minute)" aria-label="Минуты" @input="minute = clamp($event, 59)" />
  </div>
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn text" @click="ok">ОК</button>
  </div>
</template>

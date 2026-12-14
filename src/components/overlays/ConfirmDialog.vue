<script setup lang="ts">
import { onUnmounted } from 'vue';

const props = defineProps<{
  title: string; text: string; ok: string; cancel?: string; done: (yes: boolean) => void; close: () => void;
}>();

let answered = false;
function answer(yes: boolean): void {
  answered = true;
  props.close();
  props.done(yes);
}
// Escape или нажатие мимо диалога — это отказ.
onUnmounted(() => {
  if (!answered) props.done(false);
});
</script>

<template>
  <h2 class="dialog-title">{{ title }}</h2>
  <p class="dialog-text">{{ text }}</p>
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="answer(false)">{{ cancel ?? 'Отмена' }}</button>
    <button type="button" class="btn filled danger" @click="answer(true)">{{ ok }}</button>
  </div>
</template>

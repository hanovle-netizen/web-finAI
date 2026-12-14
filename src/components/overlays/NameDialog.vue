<!-- Диалог с одним полем; закрывается, только если сохранить удалось. -->
<script setup lang="ts">
import { ref } from 'vue';
import TextField from '../base/TextField.vue';

const props = defineProps<{
  title: string; initial?: string; ok: string; hint?: string; showHint?: boolean;
  save: (name: string) => Promise<boolean>; close: () => void;
}>();
const name = ref(props.initial ?? '');

async function submit(): Promise<void> {
  const value = name.value.trim();
  if (value && (await props.save(value))) props.close();
}
</script>

<template>
  <h2 class="dialog-title">{{ title }}</h2>
  <TextField v-model="name" label="Название" focus :title="hint" @keydown.enter="submit" />
  <p v-if="hint && showHint" class="footnote">{{ hint }}</p>
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn filled" @click="submit">{{ ok }}</button>
  </div>
</template>

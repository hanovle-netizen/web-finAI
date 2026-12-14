<!-- Шапка и прокручиваемое тело; шапка слегка окрашивается, когда под неё уехало содержимое. -->
<script setup lang="ts">
import { ref } from 'vue';
import AppBar from './AppBar.vue';

defineProps<{ title?: string; back?: boolean }>();
const emit = defineEmits<{ refresh: [] }>();
const scrolled = ref(false);

// Потянуть вниз, чтобы обновить — как RefreshIndicator.
let pullY: number | null = null;
function pullStart(e: PointerEvent): void {
  pullY = (e.currentTarget as HTMLElement).scrollTop === 0 && e.pointerType === 'touch' ? e.clientY : null;
}
function pullEnd(e: PointerEvent): void {
  if (pullY !== null && e.clientY - pullY > 90) emit('refresh');
  pullY = null;
}
</script>

<template>
  <AppBar :title="title" :back="back" :scrolled="scrolled">
    <template v-if="$slots.title" #title><slot name="title" /></template>
    <slot name="actions" />
  </AppBar>
  <main class="scroll" @scroll="scrolled = ($event.currentTarget as HTMLElement).scrollTop > 0" @pointerdown="pullStart" @pointerup="pullEnd">
    <slot />
  </main>
</template>

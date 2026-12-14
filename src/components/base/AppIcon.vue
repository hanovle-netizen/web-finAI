<!-- Значки Material Icons с теми же именами, что в Flutter: «home_outlined», «send_rounded». -->
<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ name: string; size?: number; color?: string }>();

const view = computed(() => {
  for (const [suffix, font] of [['_outlined', 'material-icons-outlined'], ['_rounded', 'material-icons-round']] as const) {
    if (props.name.endsWith(suffix)) return { font, glyph: props.name.slice(0, -suffix.length) };
  }
  return { font: 'material-icons', glyph: props.name };
});
</script>

<template>
  <span :class="[view.font, 'icon']" :style="{ fontSize: size ? `${size}px` : undefined, color }" aria-hidden="true">{{ view.glyph }}</span>
</template>

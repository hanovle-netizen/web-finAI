<script setup lang="ts">
import { categoryGlyph } from '../../composables/categoryIcons';
import AppIcon from './AppIcon.vue';

withDefaults(defineProps<{ icon: string; color: string; size?: number }>(), { size: 40 });
</script>

<template>
  <div class="badge" :style="{ width: `${size}px`, height: `${size}px`, background: `color-mix(in srgb, ${color} 15%, transparent)` }">
    <AppIcon :name="categoryGlyph(icon)" :color="color" :size="size * 0.52" />
  </div>
</template>

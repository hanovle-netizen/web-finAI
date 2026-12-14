<script setup lang="ts">
import AppIcon from './AppIcon.vue';

defineProps<{ label: string; value: string; color: string; icon: string }>();
</script>

<template>
  <div class="card stat">
    <span class="stat-icon" :style="{ background: `color-mix(in srgb, ${color} 15%, transparent)` }">
      <AppIcon :name="icon" :color="color" :size="20" />
    </span>
    <span class="stat-label">{{ label }}</span>
    <span class="stat-value">{{ value }}</span>
  </div>
</template>

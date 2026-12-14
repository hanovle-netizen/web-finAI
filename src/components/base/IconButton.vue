<script setup lang="ts">
import AppIcon from './AppIcon.vue';

defineProps<{ icon: string; label: string; disabled?: boolean }>();
</script>

<template>
  <button type="button" class="icon-btn" :title="label" :aria-label="label" :disabled="disabled">
    <AppIcon :name="icon" />
  </button>
</template>

<script setup lang="ts">
import AppIcon from './base/AppIcon.vue';

defineProps<{ icon: string; title: string; subtitle?: string; danger?: boolean }>();
</script>

<template>
  <button type="button" class="list-tile" :class="{ 'danger-text': danger }">
    <AppIcon :name="icon" />
    <span class="grow"><span class="body-large">{{ title }}</span><span v-if="subtitle !== undefined" class="sub">{{ subtitle }}</span></span>
    <AppIcon v-if="!danger" name="chevron_right" />
  </button>
</template>

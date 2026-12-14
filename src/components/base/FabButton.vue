<script setup lang="ts">
import AppIcon from './AppIcon.vue';

withDefaults(defineProps<{ label?: string }>(), { label: 'Добавить операцию' });
</script>

<template>
  <button type="button" class="fab" :aria-label="label"><AppIcon name="add" /></button>
</template>

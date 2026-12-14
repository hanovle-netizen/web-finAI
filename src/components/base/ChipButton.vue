<script setup lang="ts">
import AppIcon from './AppIcon.vue';

defineProps<{ label: string; selected?: boolean; dot?: string }>();
</script>

<template>
  <button type="button" class="chip" :class="{ selected }">
    <AppIcon v-if="selected && !dot" name="check" :size="18" />
    <i v-if="dot" class="chip-dot" :style="{ background: dot }"></i>
    {{ label }}
  </button>
</template>

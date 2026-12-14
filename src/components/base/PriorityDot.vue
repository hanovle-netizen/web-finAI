<script setup lang="ts">
import { PRIORITY_COLORS } from '../../composables/labels';
import type { TaskPriority } from '../../types';

defineProps<{ priority: TaskPriority | null }>();
</script>

<template>
  <i v-if="priority" class="priority-dot" :style="{ background: PRIORITY_COLORS[priority] }"></i>
</template>

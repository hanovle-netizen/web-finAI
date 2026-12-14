<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 36 });
</script>

<template>
  <span class="spinner" :style="{ width: `${size}px`, height: `${size}px` }" role="progressbar" aria-label="Загрузка"></span>
</template>

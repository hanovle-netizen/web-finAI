<script setup lang="ts">
defineProps<{ checked: boolean }>();
const emit = defineEmits<{ change: [checked: boolean] }>();
</script>

<template>
  <input
    type="checkbox" class="checkbox" :checked="checked" aria-label="Выполнено"
    @click.stop @change="emit('change', ($event.target as HTMLInputElement).checked)"
  />
</template>

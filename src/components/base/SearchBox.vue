<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import IconButton from './IconButton.vue';

defineProps<{ modelValue: string; hint: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
</script>

<template>
  <div class="search">
    <AppIcon name="search" :size="20" />
    <input :value="modelValue" :placeholder="hint" :aria-label="hint" @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)" />
    <IconButton v-if="modelValue" icon="close" label="Очистить поиск" @click="emit('update:modelValue', '')" />
  </div>
</template>

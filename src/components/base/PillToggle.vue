<!-- Скользящий переключатель из двух или трёх вариантов. -->
<script setup lang="ts" generic="T">
import { computed } from 'vue';

const props = defineProps<{ options: { value: T; label: string; color: string }[]; modelValue: T; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const index = computed(() => Math.max(0, props.options.findIndex((o) => o.value === props.modelValue)));
const thumbLeft = computed(() => {
  if (props.options.length === 3) return `calc(${index.value} * (100% - 8px) / 3 + 4px)`;
  return index.value ? 'calc(50% + 0px)' : '4px';
});
</script>

<template>
  <div class="pill" :class="{ disabled, three: options.length === 3 }">
    <div class="pill-thumb" :style="{ left: thumbLeft, background: options[index]?.color }"></div>
    <button
      v-for="(o, i) in options" :key="i" type="button" :class="{ active: i === index }" :disabled="disabled"
      @click="emit('update:modelValue', o.value)"
    >{{ o.label }}</button>
  </div>
</template>

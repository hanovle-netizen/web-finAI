<!-- Сегментированная кнопка Material. -->
<script setup lang="ts" generic="T">
import AppIcon from './AppIcon.vue';

withDefaults(defineProps<{ items: { value: T; label: string; icon?: string }[]; modelValue: T; check?: boolean }>(), { check: true });
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();
</script>

<template>
  <div class="segmented">
    <button
      v-for="(s, i) in items" :key="i" type="button" :class="{ on: s.value === modelValue }"
      :aria-pressed="s.value === modelValue" @click="emit('update:modelValue', s.value)"
    >
      <AppIcon v-if="(s.value === modelValue && check) || s.icon" :name="s.value === modelValue && check ? 'check' : s.icon!" :size="18" />
      <span>{{ s.label }}</span>
    </button>
  </div>
</template>

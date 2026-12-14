<!-- Поле с «плавающей» подписью. -->
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  label: string; modelValue: string; suffix?: string; prefixIcon?: string; multiline?: boolean; focus?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
// Атрибуты (type, inputmode, onKeydown) относятся к самому полю ввода, а не к обёртке.
defineOptions({ inheritAttrs: false });

const input = ref<HTMLInputElement | HTMLTextAreaElement>();
onMounted(() => {
  if (props.focus) input.value?.focus();
});
</script>

<template>
  <label class="field" :class="{ 'with-icon': prefixIcon }">
    <AppIcon v-if="prefixIcon" :name="prefixIcon" class="prefix" />
    <component
      :is="multiline ? 'textarea' : 'input'" ref="input" v-bind="$attrs" :value="modelValue" placeholder=" "
      :rows="multiline ? 2 : undefined"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
    <span class="field-label">{{ label }}</span>
    <span v-if="suffix" class="field-suffix">{{ suffix }}</span>
  </label>
</template>

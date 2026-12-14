<!-- Поле, значение которого выбирается нажатием (дата, категория). -->
<script setup lang="ts">
defineProps<{ label: string; disabled?: boolean }>();
const emit = defineEmits<{ pick: [event: MouseEvent] }>();
</script>

<template>
  <div class="field picker" :class="{ disabled }">
    <button type="button" class="picker-body" :disabled="disabled" @click="emit('pick', $event)">
      <span class="field-label">{{ label }}</span>
      <span class="picker-value"><slot /></span>
    </button>
    <slot name="trailing" />
  </div>
</template>

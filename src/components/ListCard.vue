<!-- Карточка строки списка. С `tappable` нажимается мышью и клавиатурой. -->
<script setup lang="ts">
defineProps<{ title: string; subtitle?: string | null; titleClass?: string; tappable?: boolean }>();
</script>

<template>
  <div class="card list-card" :class="{ tappable }" :role="tappable ? 'button' : undefined" :tabindex="tappable ? 0 : undefined">
    <slot name="leading" />
    <div class="grow">
      <div class="body-large" :class="titleClass">{{ title }}</div>
      <div v-if="subtitle" class="sub">{{ subtitle }}</div>
    </div>
    <slot />
  </div>
</template>

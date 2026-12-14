<!-- Шапка экрана. С `back` — кнопка «Назад» для экранов поверх вкладок. -->
<script setup lang="ts">
import { useRouter } from 'vue-router';
import IconButton from './IconButton.vue';

defineProps<{ title?: string; back?: boolean; scrolled?: boolean }>();
const router = useRouter();

function goBack(): void {
  // По прямой ссылке «Назад» ведёт на вкладку, а не уводит с сайта.
  if (router.options.history.state.back) router.back();
  else void router.push('/settings');
}
</script>

<template>
  <header class="app-bar" :class="{ scrolled }">
    <IconButton v-if="back" icon="arrow_back" label="Назад" @click="goBack" />
    <div class="app-bar-title"><span><slot name="title">{{ title }}</slot></span></div>
    <slot />
  </header>
</template>

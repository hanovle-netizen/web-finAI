<!-- Изогнутая нижняя панель — те же кривые, что в пакете curved_navigation_bar (ширина панели = 1). -->
<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { TABS } from '../router';
import AppIcon from './base/AppIcon.vue';

const NOTCH = 'M-1 0L-0.1 0C0.04 3.3 0 39.6 0.1 39.6C0.2 39.6 0.16 3.3 0.3 0L2 0L2 66L-1 66Z';
defineProps<{ index: number }>();
</script>

<template>
  <nav class="nav">
    <svg class="nav-shape" viewBox="-1 0 3 66" preserveAspectRatio="none" :style="{ transform: `translateX(${(index * 20) / 3}%)` }">
      <path :d="NOTCH" />
    </svg>
    <span class="nav-circle" :style="{ left: `calc(${index * 20 + 10}% - 21px)` }"></span>
    <RouterLink
      v-for="(tab, i) in TABS" :key="tab.path" :to="`/${tab.path}`" :class="{ active: i === index }" :title="tab.label"
      :aria-label="tab.label" :aria-current="i === index ? 'page' : undefined"
    ><AppIcon :name="tab.icon" :size="26" /></RouterLink>
  </nav>
</template>

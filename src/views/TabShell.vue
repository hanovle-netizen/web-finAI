<!-- home_shell.dart: все вкладки живут одновременно, поэтому каждая помнит свою прокрутку. -->
<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import NavBar from '../components/NavBar.vue';
import { TABS } from '../router';
import BudgetsView from './BudgetsView.vue';
import CalendarView from './CalendarView.vue';
import ChatView from './ChatView.vue';
import DashboardView from './DashboardView.vue';
import SettingsView from './SettingsView.vue';

const views = [DashboardView, CalendarView, ChatView, BudgetsView, SettingsView];
const route = useRoute();
const current = ref(0);
// Пока открыт экран поверх вкладок, под ним остаётся прежняя вкладка.
watch(() => route.meta.tab, (tab) => {
  if (typeof tab === 'number') current.value = tab;
}, { immediate: true });
</script>

<template>
  <div class="panes">
    <section v-for="(view, i) in views" :key="TABS[i]!.path" class="pane" :class="{ active: i === current }">
      <component :is="view" :active="i === current" />
    </section>
  </div>
  <NavBar :index="current" />
</template>

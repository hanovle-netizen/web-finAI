<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import BaseSpinner from './components/base/BaseSpinner.vue';
import OverlayHost from './components/overlays/OverlayHost.vue';
import { useSessionStore } from './stores/session';
import { useUiStore } from './stores/ui';
import ConnectionErrorView from './views/ConnectionErrorView.vue';
import LoginView from './views/LoginView.vue';
import TabShell from './views/TabShell.vue';

const session = useSessionStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

const dark = window.matchMedia('(prefers-color-scheme: dark)');
const systemDark = ref(dark.matches);
const onScheme = (e: MediaQueryListEvent) => (systemDark.value = e.matches);
onMounted(() => dark.addEventListener('change', onScheme));
onUnmounted(() => dark.removeEventListener('change', onScheme));
watch(
  () => (ui.themeMode === 'system' ? (systemDark.value ? 'dark' : 'light') : ui.themeMode),
  (theme) => (document.documentElement.dataset.theme = theme),
  { immediate: true },
);

watch(() => route.fullPath, () => ui.closeAll());
watch(() => session.authenticated, (yes) => {
  if (!yes) void router.replace('/');
});
</script>

<template>
  <div v-if="!session.initialized" class="center fill"><BaseSpinner /></div>
  <template v-else-if="!session.authenticated">
    <ConnectionErrorView v-if="session.initError !== null" />
    <LoginView v-else />
  </template>
  <template v-else>
    <TabShell />
    <RouterView v-slot="{ Component }">
      <section v-if="route.meta.subpage" :key="`${route.fullPath}|${session.currentLedgerId}`" class="subpage">
        <component :is="Component" />
      </section>
    </RouterView>
  </template>
  <OverlayHost />
</template>

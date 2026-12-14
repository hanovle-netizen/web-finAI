<!-- connection_error_screen.dart. -->
<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from '../components/base/AppIcon.vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import { useSessionStore } from '../stores/session';

const session = useSessionStore();
const retrying = ref(false);

async function retry(): Promise<void> {
  retrying.value = true;
  await session.init();
  retrying.value = false;
}
</script>

<template>
  <main class="scroll centered">
    <div class="auth">
      <AppIcon name="cloud_off_rounded" :size="56" color="var(--primary)" class="center" />
      <h2 class="headline center">Нет связи с сервером</h2>
      <p class="muted center">Ты не разлогинен — приложение просто не достучалось до бэкенда. Проверь, что сервер запущен, и попробуй снова.</p>
      <p v-if="session.initError" class="error-text center small">{{ session.initError }}</p>
      <button type="button" class="btn filled auth-main" :disabled="retrying" @click="retry">
        <BaseSpinner v-if="retrying" :size="20" /><template v-else>Повторить</template>
      </button>
      <button type="button" class="btn text" :disabled="retrying" @click="session.logout()">Выйти из аккаунта</button>
    </div>
  </main>
</template>

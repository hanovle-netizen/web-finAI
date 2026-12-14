<!-- login_screen.dart. -->
<script setup lang="ts">
import { reactive } from 'vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import TextField from '../components/base/TextField.vue';
import { useSessionStore } from '../stores/session';

const session = useSessionStore();
const form = reactive({ username: '', password: '', register: false });

async function submit(): Promise<void> {
  const username = form.username.trim();
  if (!username || !form.password) return;
  await session.signIn(username, form.password, form.register);
  if (session.authenticated) form.password = '';
}
</script>

<template>
  <main class="scroll centered">
    <form class="auth" @submit.prevent="submit">
      <img class="app-icon" :src="'./app_icon.png'" alt="СчитAI" width="96" height="96" />
      <p class="muted center">{{ form.register ? 'Создай личный аккаунт' : 'Войди в свой аккаунт' }}</p>
      <TextField v-model="form.username" label="Логин" prefix-icon="person_outline" autocomplete="username" />
      <TextField
        v-model="form.password" label="Пароль" prefix-icon="lock_outline" type="password"
        :autocomplete="form.register ? 'new-password' : 'current-password'"
      />
      <p v-if="session.authError" class="error-text" role="alert">{{ session.authError }}</p>
      <button type="submit" class="btn filled auth-main" :disabled="session.loading">
        <BaseSpinner v-if="session.loading" :size="20" />
        <template v-else>{{ form.register ? 'Зарегистрироваться' : 'Войти' }}</template>
      </button>
      <button type="button" class="btn text" @click="form.register = !form.register">
        {{ form.register ? 'У меня уже есть аккаунт' : 'Первый раз — создать аккаунт' }}
      </button>
    </form>
  </main>
</template>

<script setup lang="ts">
import { reactive } from 'vue';
import { useSessionStore } from '../../stores/session';
import { useUiStore } from '../../stores/ui';
import BaseSpinner from '../base/BaseSpinner.vue';
import TextField from '../base/TextField.vue';

const props = defineProps<{ close: () => void }>();
const session = useSessionStore();
const form = reactive({ current: '', next: '', error: null as string | null, saving: false });

async function submit(): Promise<void> {
  // Сервер требует не короче 8 символов.
  if (!form.current || form.next.length < 8) {
    form.error = 'Новый пароль должен быть не короче 8 символов';
    return;
  }
  form.saving = true;
  form.error = null;
  if (await session.changePassword(form.current, form.next)) {
    props.close();
    useUiStore().snackbar('Пароль изменён');
  } else {
    form.saving = false;
    form.error = session.lastFailure ?? 'Не удалось сменить пароль';
  }
}
</script>

<template>
  <h2 class="dialog-title">Сменить пароль</h2>
  <TextField v-model="form.current" label="Текущий пароль" type="password" focus />
  <TextField v-model="form.next" label="Новый пароль" type="password" />
  <p v-if="form.error" class="error-text">{{ form.error }}</p>
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn filled" :disabled="form.saving" @click="submit">
      <BaseSpinner v-if="form.saving" :size="18" /><template v-else>Сохранить</template>
    </button>
  </div>
</template>

<!-- memory_screen.dart. -->
<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from '../components/base/AppIcon.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import { useChatStore } from '../stores/chat';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';

const session = useSessionStore();
const chat = useChatStore();
const ui = useUiStore();
const draft = ref<string | null>(null);
const busy = ref(false);

async function run(action: () => Promise<boolean>, done?: string): Promise<void> {
  busy.value = true;
  const ok = await action();
  busy.value = false;
  if (ok && done) ui.snackbar(done);
}

async function confirmThen(title: string, text: string, action: () => Promise<boolean>, done?: string): Promise<void> {
  if (await ui.confirm({ title, text, ok: 'Очистить' })) await run(action, done);
}

const clearSummary = () =>
  confirmThen('Очистить выжимку?', 'Ассистент забудет накопленные привычки категоризации. Сама переписка останется.', async () => {
    const ok = await chat.clearMemory();
    if (ok) draft.value = '';
    return ok;
  });
const save = () => run(() => chat.updateMemory((draft.value ?? chat.memory).trim()), 'Память сохранена');
const clearChat = () =>
  confirmThen('Очистить переписку?',
    'Все сообщения чата в этом разделе удалятся безвозвратно. Записанные операции, планы и заметки останутся на месте.',
    chat.clearHistory, 'Переписка очищена');
</script>

<template>
  <ScreenPage title="Память ассистента" back>
    <div class="form-page">
      <b>Раздел «{{ session.currentLedger?.name ?? '' }}»</b>
      <p class="hint flush">Раз в ~20 сообщений ассистент сам выжимает важное из чата сюда — привычки категоризации, повторяющиеся детали. Можно править или очистить вручную.</p>
      <textarea
        class="memory" rows="6" placeholder="Пока пусто" aria-label="Выжимка" :value="draft ?? chat.memory"
        @input="draft = ($event.target as HTMLTextAreaElement).value"
      ></textarea>
      <div class="two">
        <button type="button" class="btn outlined" :disabled="busy" @click="clearSummary">Очистить выжимку</button>
        <button type="button" class="btn filled" :disabled="busy" @click="save">Сохранить</button>
      </div>
      <hr />
      <b>Переписка с ассистентом</b>
      <p class="hint flush">Кроме выжимки выше ассистент видит последние сообщения самого чата — очистка выжимки их не трогает. Сейчас в разделе сообщений: {{ chat.messages.length }}.</p>
      <button type="button" class="btn outlined wide danger-text" :disabled="busy" @click="clearChat">
        <AppIcon name="delete_sweep_outlined" :size="18" />Очистить переписку
      </button>
    </div>
  </ScreenPage>
</template>

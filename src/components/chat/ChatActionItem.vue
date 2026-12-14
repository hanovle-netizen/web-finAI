<!-- Действие ассистента: ждёт подтверждения, выполнено или отменено. -->
<script setup lang="ts">
import { computed } from 'vue';
import { api } from '../../api';
import { useChatStore } from '../../stores/chat';
import { useFinanceStore } from '../../stores/finance';
import { messageOf, useSessionStore } from '../../stores/session';
import { useUiStore } from '../../stores/ui';
import type { ChatAction, ChatMessage } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import CategoryDetailSheet from '../overlays/CategoryDetailSheet.vue';
import NoteSheet from '../overlays/NoteSheet.vue';
import TransactionSheet from '../overlays/TransactionSheet.vue';

const UNDOABLE: Record<string, (a: ChatAction) => unknown> = {
  add_transaction: (a) => a.transaction_id,
  add_note: (a) => a.note_id,
  delete_transaction: (a) => a.restore_data,
  delete_recurring_plan: (a) => a.restore_data,
  delete_note: (a) => a.restore_data,
  delete_recurring_task: (a) => a.restore_data,
};

const props = defineProps<{ message: ChatMessage; action: ChatAction; index: number }>();
const chat = useChatStore();
const session = useSessionStore();
const ui = useUiStore();

const openable = computed(() =>
  props.action.transaction_id !== null || props.action.note_id !== null || props.action.category_id !== null);
const undoable = computed(() => props.message.id !== null && !!UNDOABLE[props.action.type]?.(props.action));

async function open(): Promise<void> {
  const a = props.action;
  if (a.transaction_id !== null) {
    const found = await useFinanceStore().findTransaction(a.transaction_id);
    if (found) ui.sheet(TransactionSheet, { existing: found });
    else ui.snackbar('Операция не найдена — возможно, уже удалена');
  } else if (a.note_id !== null) {
    try {
      const note = (await api.notes(session.currentLedgerId as number)).find((n) => n.id === a.note_id);
      if (note) ui.sheet(NoteSheet, { existing: note });
      else ui.snackbar('Заметка не найдена — возможно, уже удалена');
    } catch (e) {
      ui.snackbar(messageOf(e), true);
    }
  } else if (a.category_id !== null) {
    const category = session.categoryById(a.category_id);
    if (category) ui.sheet(CategoryDetailSheet, { category });
    else ui.snackbar('Категория не найдена');
  }
}

async function undo(): Promise<void> {
  const yes = await ui.confirm({ title: 'Отменить действие?', text: props.action.detail, ok: 'Отменить', cancel: 'Не отменять' });
  if (yes) await chat.undo(props.message, props.index);
}
</script>

<template>
  <div v-if="action.pending" class="pending-action">
    <div class="action-text">⏳ {{ action.detail }}</div>
    <div class="row">
      <button type="button" class="btn text danger-text" :disabled="message.id === null" @click="chat.decide(message, index, true)">Подтвердить</button>
      <button type="button" class="btn text" :disabled="message.id === null" @click="chat.decide(message, index, false)">Отклонить</button>
    </div>
  </div>
  <div v-else-if="action.cancelled" class="action cancelled">Отменено: {{ action.detail }}</div>
  <div
    v-else class="action" :class="{ tappable: openable }" :role="openable ? 'button' : undefined"
    :tabindex="openable ? 0 : undefined" @click="open"
  >
    <span>✓ {{ action.detail }}</span>
    <AppIcon v-if="openable" name="chevron_right_rounded" :size="14" />
    <button v-if="undoable" type="button" class="plain action-cancel" aria-label="Отменить действие" @click.stop="undo"><AppIcon name="close_rounded" :size="14" /></button>
  </div>
</template>

// Чат с ассистентом: переписка, подтверждение и отмена действий, память раздела.
import { defineStore } from 'pinia';
import { reactive, ref } from 'vue';
import { ApiCancelled, api } from '../api';
import { asDataUrl } from '../composables/images';
import type { ChatAction, ChatHistoryItem, ChatMessage } from '../types';
import { useFinanceStore } from './finance';
import { useNotesStore } from './notes';
import { messageOf, useSessionStore } from './session';
import { useUiStore } from './ui';

export const CHAT_PAGE = 50;
export const MAX_IMAGES = 5;

const toMessage = (m: ChatHistoryItem): ChatMessage => ({ ...m, key: `srv-${m.id}`, isError: false });

const dataUrls = async (images: string[]) =>
  (await Promise.all(images.map(asDataUrl))).filter((x): x is string => x !== null);

export const useChatStore = defineStore('chat', () => {
  const session = () => useSessionStore();

  const messages = ref<ChatMessage[]>([]);
  const hasMore = ref(false);
  const loadingOlder = ref(false);
  const sending = ref(false);
  const memory = ref('');
  /** Набранный, но не отправленный вопрос. */
  const draft = reactive({ text: '', images: [] as string[] });
  let controller: AbortController | null = null;
  let localKey = 0;

  function reset(): void {
    controller?.abort();
    messages.value = [];
    hasMore.value = false;
    loadingOlder.value = false;
    memory.value = '';
  }

  const load = () =>
    session().forLedger((id) => api.chatHistory(id, CHAT_PAGE), (page) => {
      messages.value = page.map(toMessage);
      hasMore.value = page.length === CHAT_PAGE;
    });

  const loadMemory = () => session().forLedger(api.memory, (v) => (memory.value = v.summary ?? ''));

  async function loadOlder(): Promise<void> {
    const oldest = messages.value.find((m) => m.id !== null)?.id;
    if (!oldest || !hasMore.value || loadingOlder.value) return;
    loadingOlder.value = true;
    await session().mutate(() =>
      session().forLedger((id) => api.chatHistory(id, CHAT_PAGE, oldest), (page) => {
        messages.value = [...page.map(toMessage), ...messages.value];
        hasMore.value = page.length === CHAT_PAGE;
      }));
    loadingOlder.value = false;
  }

  /** Отправляет сообщение и добавляет ответ. При повторе вопрос уже на экране. */
  async function send(text: string, images: string[], appendUser = true): Promise<void> {
    const id = session().currentLedgerId;
    if (id === null || sending.value) return;
    const push = (m: Partial<ChatMessage> & Pick<ChatMessage, 'role' | 'content'>) =>
      messages.value.push({ key: `local-${++localKey}`, id: null, actions: [], images: [], isError: false, ...m });
    const own = new AbortController();
    controller = own;
    sending.value = true;
    if (appendUser) push({ role: 'user', content: text || '📷 Фото', images });
    try {
      const result = await api.chat(id, text, images, own.signal);
      if (session().currentLedgerId !== id) return;
      // message_id = null — попытка не удалась и в историю сервера не попала.
      push({ role: 'assistant', id: result.message_id, content: result.reply, actions: result.actions, isError: result.message_id === null });
      if (result.actions.length) await session().refresh();
    } catch (e) {
      if (session().currentLedgerId !== id) return;
      if (e instanceof ApiCancelled) {
        if (appendUser) messages.value.pop();
      } else {
        push({ role: 'assistant', content: `Ошибка: ${messageOf(e)}`, isError: true });
      }
    } finally {
      sending.value = false;
    }
  }

  /** Отправка того, что набрано в поле ввода. */
  async function sendDraft(text = draft.text): Promise<void> {
    const message = text.trim();
    const images = [...draft.images];
    if ((!message && !images.length) || sending.value) return;
    draft.text = '';
    draft.images = [];
    await send(message, images);
  }

  const cancel = (): void => controller?.abort();

  /** «Подтвердить» / «Отклонить» для предложенного изменения. */
  async function decide(message: ChatMessage, index: number, yes: boolean, surface = true): Promise<boolean> {
    const messageId = message.id;
    if (messageId === null) return false;
    const ok = await session().mutate(async () => {
      const updated = await api.decideAction(messageId, index, yes);
      message.content = updated.content;
      message.actions = updated.actions;
    }, surface);
    // Отказ (уже обработано, запись изменилась) — показываем то, что реально на сервере.
    if (!ok) await session().mutate(load, false);
    if (ok && yes) await session().mutate(session().refresh, false);
    return ok;
  }

  async function revert(action: ChatAction): Promise<boolean> {
    const finance = useFinanceStore();
    const notes = useNotesStore();
    const restore = action.restore_data as Record<string, never> | null;
    if (action.type === 'add_transaction' && action.transaction_id) return finance.deleteTransaction(action.transaction_id);
    if (action.type === 'add_note' && action.note_id) return notes.deleteNote(action.note_id, false);
    if (!restore) return true;
    if (action.type === 'delete_transaction') return finance.addTransaction(restore as never, false);
    if (action.type === 'delete_note') return notes.addNote(restore, false);
    if (action.type === 'delete_recurring_plan') {
      return finance.updateRecurringPlan(restore['recurring_plan_id'], { is_active: true }, false);
    }
    if (action.type === 'delete_recurring_task') {
      return session().mutate(() => api.updateRecurringTask(restore['recurring_task_id'], { is_active: true }), false);
    }
    return true;
  }

  /** Откат уже выполненного действия ассистента. */
  async function undo(message: ChatMessage, index: number): Promise<void> {
    const action = message.actions[index];
    const messageId = message.id;
    if (!action || messageId === null) return;
    if (!(await revert(action))) {
      useUiStore().snackbar(session().lastFailure ?? 'Не удалось отменить', true);
      return;
    }
    action.cancelled = true;
    // Отметка на сервере не даёт отменить одно и то же дважды.
    await session().mutate(() => api.decideAction(messageId, index, false), false);
  }

  /** Повтор не должен оставить после себя дубль записи или висящее предложение. */
  async function discard(message: ChatMessage): Promise<void> {
    for (let i = 0; i < message.actions.length; i++) {
      if (message.actions[i]?.pending) await decide(message, i, false, false);
    }
    for (const a of message.actions) {
      if (a.cancelled) continue;
      if (a.type === 'add_transaction' && a.transaction_id) await useFinanceStore().deleteTransaction(a.transaction_id);
      else if (a.type === 'add_note' && a.note_id) await useNotesStore().deleteNote(a.note_id, false);
    }
  }

  async function retry(message: ChatMessage): Promise<void> {
    const index = messages.value.indexOf(message);
    const question = messages.value.slice(0, index).reverse().find((m) => m.role === 'user');
    if (!question || sending.value) return;
    await discard(message);
    const at = messages.value.findIndex((m) => m.key === message.key);
    if (at >= 0) messages.value.splice(at, 1);
    await send(question.content, await dataUrls(question.images), false);
  }

  /** Последний вопрос возвращается в поле ввода, действия старого ответа откатываются. */
  async function editLast(question: ChatMessage): Promise<void> {
    const reply = messages.value[messages.value.indexOf(question) + 1];
    if (reply?.role === 'assistant') await discard(reply);
    const at = messages.value.findIndex((m) => m.key === question.key);
    if (at >= 0) messages.value.splice(at);
    draft.text = question.content;
    draft.images = await dataUrls(question.images);
  }

  const updateMemory = (summary: string) =>
    session().mutate(async () => {
      await api.updateMemory(session().ledgerId(), summary);
      await loadMemory();
    });

  const clearMemory = () =>
    session().mutate(async () => {
      await api.clearMemory(session().ledgerId());
      memory.value = '';
    });

  const clearHistory = () =>
    session().mutate(async () => {
      await api.clearChat(session().ledgerId());
      messages.value = [];
      hasMore.value = false;
    });

  return {
    messages, hasMore, loadingOlder, sending, memory, draft, reset, load, loadMemory, loadOlder, send, sendDraft,
    cancel, decide, undo, retry, editLast, updateMemory, clearMemory, clearHistory,
  };
});

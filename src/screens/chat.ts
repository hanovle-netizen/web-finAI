// chat_screen.dart; подтверждение и отмена действий — как в прежнем веб-клиенте (chat.js).
import { api } from '../api';
import { h, type Child } from '../dom';
import { render } from '../render';
import {
  cancelChat, categoryById, chat, decideAction, deleteNote, deleteTransaction, findTransaction, loadOlderChat,
  messageOf, sendChat, state, undoAction,
} from '../state';
import type { ChatAction, ChatMessage } from '../types';
import { appBar, iconButton, ledgerSwitcher, spinner } from '../ui/common';
import { icon } from '../ui/icons';
import { asDataUrl, imageSrc, prepareImage } from '../ui/images';
import { confirmDialog, openLayer, sheet, snackbar } from '../ui/overlay';
import { noteSheet, transactionSheet } from '../ui/sheets';
import { categoryDetailSheet } from './budgets';

const MAX_IMAGES = 5;
const SUGGESTIONS = [
  'Пачка сигарет 270р',
  'Ожидаю доход 80000 в этом месяце',
  'Зарплата 10000 каждое 10 число',
  'Где у меня дыры в бюджете?',
];

const draft = { text: '', images: [] as string[] };

function send(text: string): void {
  const message = text.trim();
  const images = [...draft.images];
  if ((!message && !images.length) || chat.sending) return;
  draft.text = '';
  draft.images = [];
  void sendChat(message, images);
}

function pickImage(): void {
  const choose = (camera: boolean) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (camera) input.capture = 'environment';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file || draft.images.length >= MAX_IMAGES) return;
      try {
        draft.images.push(await prepareImage(file));
        render();
      } catch (e) {
        snackbar(messageOf(e), true);
      }
    };
    input.click();
  };
  sheet((close) => [
    h('button', { class: 'menu-item', onclick: () => { close(); choose(true); } }, icon('photo_camera_outlined'), 'Камера'),
    h('button', { class: 'menu-item', onclick: () => { close(); choose(false); } }, icon('photo_library_outlined'), 'Галерея'),
  ]);
}

function preview(images: string[], start: number): void {
  let index = start;
  const step = (delta: number) => () => {
    index = (index + delta + images.length) % images.length;
    render();
  };
  openLayer('full', (close) => [
    h('img', { src: imageSrc(images[index] as string), alt: 'Фото чека' }),
    iconButton('close', 'Закрыть', close, { class: 'icon-btn close' }),
    images.length > 1
      ? h('div', { class: 'pager' }, iconButton('chevron_left', 'Назад', step(-1)), `${index + 1} / ${images.length}`, iconButton('chevron_right', 'Вперёд', step(1)))
      : null,
  ]);
}

/** Повтор не должен оставить после себя дубль записи или висящее предложение. */
async function discard(message: ChatMessage): Promise<void> {
  for (let i = 0; i < message.actions.length; i++) {
    if (message.actions[i]?.pending) await decideAction(message, i, false, false);
  }
  for (const a of message.actions) {
    if (a.cancelled) continue;
    if (a.type === 'add_transaction' && a.transaction_id) await deleteTransaction(a.transaction_id);
    else if (a.type === 'add_note' && a.note_id) await deleteNote(a.note_id, false);
  }
}

const dataUrls = async (images: string[]) => (await Promise.all(images.map(asDataUrl))).filter((x): x is string => x !== null);

async function retry(message: ChatMessage): Promise<void> {
  const index = state.chatMessages.indexOf(message);
  const question = state.chatMessages.slice(0, index).reverse().find((m) => m.role === 'user');
  if (!question || chat.sending) return;
  await discard(message);
  const at = state.chatMessages.findIndex((m) => m.key === message.key);
  if (at >= 0) state.chatMessages.splice(at, 1);
  render();
  await sendChat(question.content, await dataUrls(question.images), false);
}

/** Последний вопрос возвращается в поле ввода, действия старого ответа откатываются. */
async function editLast(question: ChatMessage): Promise<void> {
  const reply = state.chatMessages[state.chatMessages.indexOf(question) + 1];
  if (reply?.role === 'assistant') await discard(reply);
  const at = state.chatMessages.findIndex((m) => m.key === question.key);
  if (at >= 0) state.chatMessages.splice(at);
  draft.text = question.content;
  draft.images = await dataUrls(question.images);
  render();
}

const UNDOABLE: Record<string, (a: ChatAction) => unknown> = {
  add_transaction: (a) => a.transaction_id,
  add_note: (a) => a.note_id,
  delete_transaction: (a) => a.restore_data,
  delete_recurring_plan: (a) => a.restore_data,
  delete_note: (a) => a.restore_data,
  delete_recurring_task: (a) => a.restore_data,
};

function opener(a: ChatAction): (() => void) | null {
  if (a.transaction_id !== null) {
    return () => void findTransaction(a.transaction_id as number).then((t) =>
      t ? transactionSheet({ existing: t }) : snackbar('Операция не найдена — возможно, уже удалена'));
  }
  if (a.note_id !== null) {
    return () => void api.notes(state.currentLedgerId as number).then(
      (all) => {
        const note = all.find((n) => n.id === a.note_id);
        if (note) noteSheet({ existing: note });
        else snackbar('Заметка не найдена — возможно, уже удалена');
      },
      (e) => snackbar(messageOf(e), true),
    );
  }
  if (a.category_id !== null) {
    return () => {
      const category = categoryById(a.category_id);
      if (category) categoryDetailSheet(category);
      else snackbar('Категория не найдена');
    };
  }
  return null;
}

function actionView(message: ChatMessage, a: ChatAction, index: number): Child {
  if (a.pending) {
    const ready = message.id !== null;
    return h('div', { class: 'pending-action' },
      h('div', { class: 'action-text' }, `⏳ ${a.detail}`),
      h('div', { class: 'row' },
        h('button', { class: 'btn text danger-text', disabled: !ready, onclick: () => void decideAction(message, index, true) }, 'Подтвердить'),
        h('button', { class: 'btn text', disabled: !ready, onclick: () => void decideAction(message, index, false) }, 'Отклонить')));
  }
  if (a.cancelled) return h('div', { class: 'action cancelled' }, `Отменено: ${a.detail}`);

  const open = opener(a);
  const cancel = async (e: Event) => {
    e.stopPropagation();
    const yes = await confirmDialog({ title: 'Отменить действие?', text: a.detail, ok: 'Отменить', cancel: 'Не отменять' });
    if (yes) await undoAction(message, index);
  };
  return h('div', { class: `action${open ? ' tappable' : ''}`, onclick: open, role: open ? 'button' : undefined, tabindex: open ? 0 : undefined },
    h('span', null, `✓ ${a.detail}`),
    open ? icon('chevron_right_rounded', { size: 14 }) : null,
    message.id !== null && UNDOABLE[a.type]?.(a)
      ? h('button', { class: 'plain action-cancel', 'aria-label': 'Отменить действие', onclick: (e: Event) => void cancel(e) }, icon('close_rounded', { size: 14 }))
      : null,
  );
}

function bubble(message: ChatMessage, canRetry: boolean, canEdit: boolean): HTMLElement {
  const small = (name: string, label: string, size: number, onclick: () => void) =>
    h('button', { class: 'bubble-btn', title: label, 'aria-label': label, onclick }, icon(name, { size }));
  const copy = () => {
    void navigator.clipboard.writeText(message.content).then(
      () => snackbar('Скопировано'),
      () => snackbar('Не удалось скопировать', true),
    );
  };
  return h('div', { class: `bubble ${message.role}${message.isError ? ' failed' : ''}`, key: message.key },
    message.isError ? h('div', { class: 'not-sent' }, icon('error_outline_rounded', { size: 14 }), 'Не отправлено') : null,
    message.images.length
      ? h('div', { class: 'bubble-images' },
          message.images.map((img, i) =>
            h('button', { class: 'plain', onclick: () => preview(message.images, i) }, h('img', { src: imageSrc(img), alt: 'Фото чека' }))))
      : null,
    h('div', { class: 'bubble-line' },
      h('span', { class: 'bubble-text' }, message.content),
      message.content ? small('copy_rounded', 'Копировать', 15, copy) : null,
      canRetry ? small('refresh_rounded', 'Повторить', 16, () => void retry(message)) : null,
      canEdit ? small('edit_outlined', 'Изменить', 15, () => void editLast(message)) : null),
    message.actions.map((a, i) => actionView(message, a, i)),
  );
}

function emptyState(): HTMLElement {
  return h('div', { class: 'chat-empty' },
    icon('smart_toy_outlined', { size: 56, color: 'var(--primary)' }),
    h('p', { class: 'muted' }, 'Напиши трату, план на месяц, спроси про бюджет или пришли фото чека'),
    h('div', { class: 'chips center-chips' },
      SUGGESTIONS.map((s) => h('button', { class: 'chip', onclick: () => send(s) }, s))));
}

export function chatScreen(): Child {
  const messages = state.chatMessages;
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const full = draft.images.length >= MAX_IMAGES;
  return [
    appBar('Арги', ledgerSwitcher()),
    h('main', {
      class: 'scroll chat-list', id: 'chat-list',
      onscroll: (e: Event) => {
        if ((e.currentTarget as HTMLElement).scrollTop <= 40) void loadOlderChat();
      },
    },
      messages.length === 0
        ? emptyState()
        : [
            state.hasMoreChat
              ? h('div', { class: 'center', key: 'older' },
                  state.loadingOlderChat
                    ? spinner(18)
                    : h('button', { class: 'btn text', onclick: () => void loadOlderChat() }, 'Загрузить более раннюю переписку'))
              : null,
            messages.map((m, i) =>
              bubble(m, !chat.sending && m.role === 'assistant' && (i === messages.length - 1 || m.isError), !chat.sending && m === lastUser)),
          ],
    ),
    chat.sending
      ? h('div', { class: 'thinking', key: 'thinking' }, spinner(16), h('span', null, 'ИИ думает…'),
          h('button', { class: 'btn text', onclick: cancelChat }, 'Отменить'))
      : null,
    draft.images.length
      ? h('div', { class: 'thumbs', key: 'thumbs' },
          draft.images.map((img, i) =>
            h('div', { class: 'thumb' },
              h('button', { class: 'plain', onclick: () => preview(draft.images, i) }, h('img', { src: img, alt: 'Фото чека' })),
              h('button', { class: 'thumb-remove', 'aria-label': 'Убрать фото', onclick: () => { draft.images.splice(i, 1); render(); } },
                icon('close', { size: 16 })))))
      : null,
    h('div', { class: 'composer', key: 'composer' },
      iconButton('photo_camera_outlined', full ? `Максимум ${MAX_IMAGES} фото` : 'Сфотографировать чек',
        chat.sending || full ? null : pickImage),
      h('textarea', {
        class: 'composer-input', rows: 1, value: draft.text, 'aria-label': 'Сообщение',
        placeholder: draft.images.length ? 'Комментарий к фото (необязательно)' : 'Например: пачка сигарет 270р',
        oninput: (e: Event) => (draft.text = (e.target as HTMLTextAreaElement).value),
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            draft.text = (e.target as HTMLTextAreaElement).value;
            send(draft.text);
            (e.target as HTMLTextAreaElement).value = draft.text;
            render();
          }
        },
      }),
      iconButton('send_rounded', 'Отправить', chat.sending ? null : () => {
        send(draft.text);
        const input = document.querySelector<HTMLTextAreaElement>('.composer-input');
        if (input) input.value = draft.text;
      }, { class: 'icon-btn send' })),
  ];
}

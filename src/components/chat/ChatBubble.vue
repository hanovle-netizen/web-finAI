<script setup lang="ts">
import { imageSrc } from '../../composables/images';
import { useChatStore } from '../../stores/chat';
import { useUiStore } from '../../stores/ui';
import type { ChatMessage } from '../../types';
import AppIcon from '../base/AppIcon.vue';
import ImagePreview from '../overlays/ImagePreview.vue';
import ChatActionItem from './ChatActionItem.vue';

const props = defineProps<{ message: ChatMessage; canRetry: boolean; canEdit: boolean }>();
const chat = useChatStore();
const ui = useUiStore();

const preview = (start: number) => ui.open('full', ImagePreview, { images: props.message.images, start });
const copy = () =>
  navigator.clipboard.writeText(props.message.content).then(
    () => ui.snackbar('Скопировано'),
    () => ui.snackbar('Не удалось скопировать', true),
  );
</script>

<template>
  <div class="bubble" :class="[message.role, { failed: message.isError }]">
    <div v-if="message.isError" class="not-sent"><AppIcon name="error_outline_rounded" :size="14" />Не отправлено</div>
    <div v-if="message.images.length" class="bubble-images">
      <button v-for="(img, i) in message.images" :key="i" type="button" class="plain" @click="preview(i)">
        <img :src="imageSrc(img)" alt="Фото чека" />
      </button>
    </div>
    <div class="bubble-line">
      <span class="bubble-text">{{ message.content }}</span>
      <button v-if="message.content" type="button" class="bubble-btn" title="Копировать" aria-label="Копировать" @click="copy"><AppIcon name="copy_rounded" :size="15" /></button>
      <button v-if="canRetry" type="button" class="bubble-btn" title="Повторить" aria-label="Повторить" @click="chat.retry(message)"><AppIcon name="refresh_rounded" :size="16" /></button>
      <button v-if="canEdit" type="button" class="bubble-btn" title="Изменить" aria-label="Изменить" @click="chat.editLast(message)"><AppIcon name="edit_outlined" :size="15" /></button>
    </div>
    <ChatActionItem v-for="(a, i) in message.actions" :key="i" :message="message" :action="a" :index="i" />
  </div>
</template>

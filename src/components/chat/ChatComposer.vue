<!-- Поле ввода с фото чека. -->
<script setup lang="ts">
import { computed } from 'vue';
import { prepareImage } from '../../composables/images';
import { MAX_IMAGES, useChatStore } from '../../stores/chat';
import { messageOf } from '../../stores/session';
import { useUiStore } from '../../stores/ui';
import IconButton from '../base/IconButton.vue';
import MenuList from '../overlays/MenuList.vue';

const chat = useChatStore();
const ui = useUiStore();
const full = computed(() => chat.draft.images.length >= MAX_IMAGES);

function choose(camera: boolean): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (camera) input.capture = 'environment';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file || full.value) return;
    try {
      chat.draft.images.push(await prepareImage(file));
    } catch (e) {
      ui.snackbar(messageOf(e), true);
    }
  };
  input.click();
}

const pickImage = () =>
  ui.sheet(MenuList, {
    variant: 'sheet',
    items: [
      { label: 'Камера', icon: 'photo_camera_outlined', action: () => choose(true) },
      { label: 'Галерея', icon: 'photo_library_outlined', action: () => choose(false) },
    ],
  });

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  void chat.sendDraft((e.target as HTMLTextAreaElement).value);
}
</script>

<template>
  <div class="composer">
    <IconButton
      icon="photo_camera_outlined" :label="full ? `Максимум ${MAX_IMAGES} фото` : 'Сфотографировать чек'"
      :disabled="chat.sending || full" @click="pickImage"
    />
    <textarea
      class="composer-input" rows="1" :value="chat.draft.text" aria-label="Сообщение"
      :placeholder="chat.draft.images.length ? 'Комментарий к фото (необязательно)' : 'Например: пачка сигарет 270р'"
      @input="chat.draft.text = ($event.target as HTMLTextAreaElement).value" @keydown="onKey"
    ></textarea>
    <IconButton icon="send_rounded" label="Отправить" class="send" :disabled="chat.sending" @click="chat.sendDraft()" />
  </div>
</template>

<!-- chat_screen.dart; подтверждение и отмена действий — как в мобильном приложении. -->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AppBar from '../components/base/AppBar.vue';
import AppIcon from '../components/base/AppIcon.vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import IconButton from '../components/base/IconButton.vue';
import ChatBubble from '../components/chat/ChatBubble.vue';
import ChatComposer from '../components/chat/ChatComposer.vue';
import LedgerSwitcher from '../components/LedgerSwitcher.vue';
import ImagePreview from '../components/overlays/ImagePreview.vue';
import { useChatStore } from '../stores/chat';
import { useUiStore } from '../stores/ui';

const SUGGESTIONS = [
  'Пачка сигарет 270р',
  'Ожидаю доход 80000 в этом месяце',
  'Зарплата 10000 каждое 10 число',
  'Где у меня дыры в бюджете?',
];

const props = defineProps<{ active: boolean }>();
const chat = useChatStore();
const ui = useUiStore();
const list = ref<HTMLElement>();
const lastUser = computed(() => [...chat.messages].reverse().find((m) => m.role === 'user'));

// Новое сообщение — чат прокручивается вниз; подгрузка старых прокрутку не трогает.
let seenKey = '';
watch([() => chat.messages.at(-1)?.key ?? '', () => props.active], async ([key, active]) => {
  if (!active || key === seenKey) return;
  seenKey = key;
  await nextTick();
  if (list.value) list.value.scrollTop = list.value.scrollHeight;
}, { immediate: true });

function onScroll(): void {
  if (list.value && list.value.scrollTop <= 40) void chat.loadOlder();
}
const removeImage = (i: number) => chat.draft.images.splice(i, 1);
const preview = (start: number) => ui.open('full', ImagePreview, { images: [...chat.draft.images], start });
</script>

<template>
  <AppBar title="Арги"><LedgerSwitcher /></AppBar>
  <main id="chat-list" ref="list" class="scroll chat-list" @scroll="onScroll">
    <div v-if="!chat.messages.length" class="chat-empty">
      <AppIcon name="smart_toy_outlined" :size="56" color="var(--primary)" />
      <p class="muted">Напиши трату, план на месяц, спроси про бюджет или пришли фото чека</p>
      <div class="chips center-chips">
        <button v-for="s in SUGGESTIONS" :key="s" type="button" class="chip" @click="chat.sendDraft(s)">{{ s }}</button>
      </div>
    </div>
    <template v-else>
      <div v-if="chat.hasMore" class="center">
        <BaseSpinner v-if="chat.loadingOlder" :size="18" />
        <button v-else type="button" class="btn text" @click="chat.loadOlder()">Загрузить более раннюю переписку</button>
      </div>
      <ChatBubble
        v-for="(m, i) in chat.messages" :key="m.key" :message="m"
        :can-retry="!chat.sending && m.role === 'assistant' && (i === chat.messages.length - 1 || m.isError)"
        :can-edit="!chat.sending && m === lastUser"
      />
    </template>
  </main>
  <div v-if="chat.sending" class="thinking">
    <BaseSpinner :size="16" /><span>ИИ думает…</span>
    <button type="button" class="btn text" @click="chat.cancel()">Отменить</button>
  </div>
  <div v-if="chat.draft.images.length" class="thumbs">
    <div v-for="(img, i) in chat.draft.images" :key="i" class="thumb">
      <button type="button" class="plain" @click="preview(i)"><img :src="img" alt="Фото чека" /></button>
      <IconButton icon="close" label="Убрать фото" class="thumb-remove" @click="removeImage(i)" />
    </div>
  </div>
  <ChatComposer />
</template>

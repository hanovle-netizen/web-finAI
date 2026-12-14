<!-- Всплывающие слои и уведомление поверх экранов. -->
<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { useUiStore } from '../../stores/ui';

const ui = useUiStore();

function escape(e: KeyboardEvent): void {
  const top = ui.layers.at(-1);
  if (e.key === 'Escape' && top) ui.close(top.id);
}
onMounted(() => document.addEventListener('keydown', escape));
onUnmounted(() => document.removeEventListener('keydown', escape));
</script>

<template>
  <div v-for="layer in ui.layers" :key="layer.id" class="layer" :class="layer.kind" @click.self="ui.close(layer.id)">
    <div class="layer-body" :class="layer.kind" :style="layer.style" role="dialog">
      <div v-if="layer.kind === 'sheet'" class="sheet-handle"></div>
      <component :is="layer.component" v-bind="layer.props" />
    </div>
  </div>
  <div v-if="ui.notice" :key="ui.notice.id" class="snackbar" :class="{ error: ui.notice.error }" role="status">
    <span>{{ ui.notice.text }}</span>
    <button v-if="ui.notice.action" type="button" class="btn text" @click="ui.runNoticeAction">{{ ui.notice.action[0] }}</button>
  </div>
</template>

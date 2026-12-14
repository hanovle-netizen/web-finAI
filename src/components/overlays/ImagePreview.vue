<script setup lang="ts">
import { ref } from 'vue';
import { imageSrc } from '../../composables/images';
import IconButton from '../base/IconButton.vue';

const props = defineProps<{ images: string[]; start: number; close: () => void }>();
const index = ref(props.start);
const step = (delta: number) => (index.value = (index.value + delta + props.images.length) % props.images.length);
</script>

<template>
  <img :src="imageSrc(images[index]!)" alt="Фото чека" />
  <IconButton icon="close" label="Закрыть" class="close" @click="close" />
  <div v-if="images.length > 1" class="pager">
    <IconButton icon="chevron_left" label="Назад" @click="step(-1)" />{{ index + 1 }} / {{ images.length }}<IconButton icon="chevron_right" label="Вперёд" @click="step(1)" />
  </div>
</template>

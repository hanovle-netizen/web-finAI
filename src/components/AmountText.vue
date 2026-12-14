<script setup lang="ts">
import { signOf, toneOf } from '../composables/labels';
import { whole } from '../format';
import type { TxType } from '../types';

defineProps<{ type: TxType; amount: number }>();
</script>

<template>
  <b class="amount" :style="{ color: toneOf(type) }">{{ signOf(type) }}{{ whole(amount) }} ₽</b>
</template>

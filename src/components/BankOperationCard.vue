<!-- Операция из банка: выбрать категорию и добавить или пропустить. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { signOf, toneOf } from '../composables/labels';
import { dateRu, fromIso, whole } from '../format';
import { useFinanceStore } from '../stores/finance';
import { useSessionStore } from '../stores/session';
import type { BankOperation } from '../types';
import BaseSpinner from './base/BaseSpinner.vue';
import SelectField from './base/SelectField.vue';

const props = defineProps<{ op: BankOperation; chosen?: number }>();
const emit = defineEmits<{ choose: [categoryId: number] }>();
const session = useSessionStore();
const finance = useFinanceStore();
const working = ref(false);

const categories = computed(() => session.categories.filter((c) => c.type === props.op.type));
const category = computed(() => props.chosen ?? categories.value[0]?.id ?? 0);
const choices = computed(() => categories.value.map((c) => ({ value: c.id, label: c.name })));

async function decide(action: () => Promise<boolean>): Promise<void> {
  working.value = true;
  await action();
  working.value = false;
}
</script>

<template>
  <div class="bank-card">
    <div class="row">
      <b class="grow clamp">{{ op.counterparty ?? op.purpose ?? 'Операция без описания' }}</b>
      <b :style="{ color: toneOf(op.type) }">{{ signOf(op.type) }}{{ whole(op.amount) }} ₽</b>
    </div>
    <span v-if="op.purpose && op.purpose !== op.counterparty" class="sub clamp">{{ op.purpose }}</span>
    <span class="sub">{{ dateRu(fromIso(op.date)) }}</span>
    <SelectField label="Категория" :choices="choices" :model-value="category" @update:model-value="emit('choose', $event)" />
    <div class="two">
      <button type="button" class="btn outlined" :disabled="working" @click="decide(() => finance.skipBankOperation(op.id))">Пропустить</button>
      <button type="button" class="btn filled" :disabled="working || !category" @click="decide(() => finance.confirmBankOperation(op.id, category))">
        <BaseSpinner v-if="working" :size="18" /><template v-else>Добавить</template>
      </button>
    </div>
  </div>
</template>

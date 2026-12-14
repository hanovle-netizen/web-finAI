<script setup lang="ts">
import { ref } from 'vue';
import { useSessionStore } from '../../stores/session';
import type { LedgerKind } from '../../types';
import SegmentedControl from '../base/SegmentedControl.vue';
import TextField from '../base/TextField.vue';

const props = defineProps<{ close: () => void }>();
const name = ref('');
const kind = ref<LedgerKind>('business');
const kinds: { value: LedgerKind; label: string }[] = [{ value: 'personal', label: 'Личное' }, { value: 'business', label: 'Бизнес' }];

function create(): void {
  if (!name.value.trim()) return;
  props.close();
  void useSessionStore().createLedger(name.value.trim(), kind.value);
}
</script>

<template>
  <h2 class="dialog-title">Новый раздел</h2>
  <TextField v-model="name" label="Название" focus title="Например «ИП»" />
  <SegmentedControl v-model="kind" :items="kinds" />
  <div class="dialog-actions">
    <button type="button" class="btn text" @click="close">Отмена</button>
    <button type="button" class="btn filled" @click="create">Создать</button>
  </div>
</template>

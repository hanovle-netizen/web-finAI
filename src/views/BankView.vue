<!-- bank_import_screen.dart. -->
<script setup lang="ts">
import { onMounted, reactive } from 'vue';
import AppIcon from '../components/base/AppIcon.vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import EmptyState from '../components/base/EmptyState.vue';
import IconButton from '../components/base/IconButton.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import BankOperationCard from '../components/BankOperationCard.vue';
import { useFinanceStore } from '../stores/finance';
import { useUiStore } from '../stores/ui';

const finance = useFinanceStore();
const ui = useUiStore();
const chosen = reactive(new Map<number, number>());
onMounted(() => void finance.loadBankPending());

async function sync(): Promise<void> {
  const before = finance.bankPending.length;
  if (!(await finance.syncBank())) return;
  const added = finance.bankPending.length - before;
  ui.snackbar(added > 0 ? `Найдено новых операций: ${added}` : 'Новых операций нет');
}
</script>

<template>
  <ScreenPage title="Синхронизация с банком" back>
    <template #actions>
      <BaseSpinner v-if="finance.bankSyncing" :size="18" />
      <IconButton v-else icon="sync_rounded" label="Синхронизировать" @click="sync" />
    </template>
    <div v-if="finance.bankPending.length" class="form-page">
      <BankOperationCard v-for="op in finance.bankPending" :key="op.id" :op="op" :chosen="chosen.get(op.id)" @choose="chosen.set(op.id, $event)" />
    </div>
    <EmptyState v-else>
      <AppIcon name="account_balance_outlined" :size="48" />
      <b>Нет операций на разбор</b>
      <p>Нажмите синхронизацию, чтобы подтянуть новые операции со счёта T-Бизнес.</p>
      <button type="button" class="btn filled" :disabled="finance.bankSyncing" @click="sync"><AppIcon name="sync_rounded" :size="18" />Синхронизировать</button>
    </EmptyState>
  </ScreenPage>
</template>

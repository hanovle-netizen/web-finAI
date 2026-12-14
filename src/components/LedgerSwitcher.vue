<script setup lang="ts">
import { ledgerIcon } from '../composables/categoryIcons';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';
import AppIcon from './base/AppIcon.vue';
import MenuList from './overlays/MenuList.vue';
import NewLedgerDialog from './overlays/NewLedgerDialog.vue';

const session = useSessionStore();
const ui = useUiStore();

function open(event: MouseEvent): void {
  ui.menu(event.currentTarget as HTMLElement, MenuList, {
    items: [
      ...session.ledgers.map((l) => ({
        label: l.name, icon: ledgerIcon(l.kind), checked: l.id === session.currentLedgerId,
        action: () => void session.switchLedger(l.id),
      })),
      { label: 'Новый раздел', icon: 'add', divider: true, action: () => ui.dialog(NewLedgerDialog) },
    ],
  });
}
</script>

<template>
  <button v-if="session.currentLedger" type="button" class="ledger-switcher" title="Сменить раздел" @click="open">
    <AppIcon :name="ledgerIcon(session.currentLedger.kind)" :size="18" />
    <span>{{ session.currentLedger.name }}</span>
    <AppIcon name="expand_more_rounded" :size="18" />
  </button>
</template>

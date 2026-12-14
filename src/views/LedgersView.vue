<!-- ledgers_screen.dart. -->
<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api';
import AppIcon from '../components/base/AppIcon.vue';
import IconButton from '../components/base/IconButton.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import NameDialog from '../components/overlays/NameDialog.vue';
import { ledgerIcon } from '../composables/categoryIcons';
import { whole } from '../format';
import { messageOf, useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';
import type { Ledger, LedgerContents } from '../types';

const session = useSessionStore();
const ui = useUiStore();
const router = useRouter();

// Итог месяца по каждому разделу: без него пришлось бы открывать их по одному.
const balances = reactive(new Map<number, number>());
const loading = ref(true);
onMounted(async () => {
  await Promise.all(session.ledgers.map((l) =>
    api.summary(l.id, session.period).then((s) => balances.set(l.id, s.balance), () => undefined)));
  loading.value = false;
});

function subtitle(l: Ledger): string {
  const balance = balances.get(l.id);
  return [
    l.is_default ? 'по умолчанию' : '',
    l.id === session.currentLedgerId ? 'открыт сейчас' : '',
    loading.value ? '...' : balance !== undefined ? `за месяц: ${balance >= 0 ? '+' : ''}${whole(balance)} ₽` : '',
  ].filter(Boolean).join(' · ');
}

function contents(c: LedgerContents): string[] {
  const rows: [number, string][] = [
    [c.transactions, 'операций'], [c.notes, 'заметок'], [c.budgets, 'планов'], [c.recurring_plans, 'регулярных платежей'],
    [c.recurring_tasks, 'повторяющихся задач'], [c.projects, 'проектов'], [c.chat_messages, 'сообщений в чате'],
  ];
  return rows.filter(([n]) => n > 0).map(([n, label]) => `${label}: ${n}`);
}

async function remove(ledger: Ledger): Promise<void> {
  let list: string[];
  try {
    list = contents(await api.ledgerContents(ledger.id));
  } catch (e) {
    ui.snackbar(messageOf(e), true);
    return;
  }
  const yes = await ui.confirm({
    title: `Удалить раздел «${ledger.name}»?`,
    text: list.length
      ? `Вместе с разделом безвозвратно удалится:\n${list.map((p) => `• ${p}`).join('\n')}\n\nОтменить это будет нельзя.`
      : 'Раздел пустой — удаляем без последствий.',
    ok: 'Удалить',
  });
  if (yes) await session.deleteLedger(ledger.id, list.length > 0);
}

async function openMemory(ledger: Ledger): Promise<void> {
  // Память привязана к открытому разделу, поэтому сначала переключаемся на него.
  if (ledger.id !== session.currentLedgerId) await session.switchLedger(ledger.id);
  await router.push('/memory');
}

const rename = (l: Ledger) =>
  ui.dialog(NameDialog, {
    title: 'Переименовать раздел', initial: l.name, ok: 'Сохранить', save: (name: string) => session.renameLedger(l.id, name),
  });
</script>

<template>
  <ScreenPage title="Разделы" back>
    <div>
      <p class="hint">Каждый раздел — отдельная книга учёта: свой баланс, бюджет, календарь и чат с ассистентом.</p>
      <div v-for="l in session.ledgers" :key="l.id" class="list-tile">
        <AppIcon :name="ledgerIcon(l.kind)" :size="22" />
        <span class="grow"><span class="body-large">{{ l.name }}</span><span class="sub">{{ subtitle(l) }}</span></span>
        <IconButton icon="psychology_outlined" label="Память ассистента" @click="openMemory(l)" />
        <IconButton icon="edit_outlined" label="Переименовать" @click="rename(l)" />
        <IconButton v-if="!l.is_default" icon="delete_outline" label="Удалить раздел" class="danger-text" @click="remove(l)" />
      </div>
    </div>
  </ScreenPage>
</template>

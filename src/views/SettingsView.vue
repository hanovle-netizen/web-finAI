<!-- settings_screen.dart. -->
<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import ScreenPage from '../components/base/ScreenPage.vue';
import SegmentedControl from '../components/base/SegmentedControl.vue';
import PasswordDialog from '../components/overlays/PasswordDialog.vue';
import SettingsRow from '../components/SettingsRow.vue';
import { useFinanceStore } from '../stores/finance';
import { useSessionStore } from '../stores/session';
import { useUiStore, type ThemeMode } from '../stores/ui';

const THEMES: { value: ThemeMode; label: string; icon: string }[] = [
  { value: 'light', label: 'Светлая', icon: 'light_mode_outlined' },
  { value: 'dark', label: 'Тёмная', icon: 'dark_mode_outlined' },
  { value: 'system', label: 'Системная', icon: 'brightness_auto_outlined' },
];

const session = useSessionStore();
const finance = useFinanceStore();
const ui = useUiStore();
const router = useRouter();
const name = computed(() => session.currentLedger?.name ?? '');

async function logout(): Promise<void> {
  const yes = await ui.confirm({
    title: 'Выйти из аккаунта?',
    text: 'Данные останутся на сервере. Для входа снова понадобится логин и пароль.',
    ok: 'Выйти',
  });
  if (yes) session.logout();
}
</script>

<template>
  <ScreenPage title="Настройки">
    <div class="settings">
      <div class="section-header">Справочники</div>
      <SettingsRow icon="label_outline" title="Категории" :subtitle="`${session.categories.length} шт. · общие для всех разделов`" @click="router.push('/categories')" />
      <SettingsRow icon="account_balance_wallet_outlined" title="Разделы" :subtitle="session.ledgers.map((l) => l.name).join(' · ')" @click="router.push('/ledgers')" />
      <SettingsRow
        icon="folder_outlined" title="Проекты"
        :subtitle="finance.projects.length ? `${finance.projects.length} шт. в разделе «${name}»` : `Нет проектов в разделе «${name}»`"
        @click="router.push('/projects')"
      />
      <hr />
      <div class="section-header">ИИ-ассистент</div>
      <SettingsRow icon="psychology_outlined" title="Память ассистента" :subtitle="`Раздел «${name}»`" @click="router.push('/memory')" />
      <template v-if="session.currentLedger?.kind === 'business'">
        <hr />
        <div class="section-header">Банк</div>
        <SettingsRow icon="account_balance_outlined" title="Синхронизация с банком" subtitle="T-Бизнес · подтягивает операции на разбор" @click="router.push('/bank')" />
      </template>
      <hr />
      <div class="section-header">Внешний вид</div>
      <div class="theme-row">
        <SegmentedControl :items="THEMES" :model-value="ui.themeMode" @update:model-value="ui.setThemeMode" />
      </div>
      <hr />
      <div class="section-header">Данные</div>
      <SettingsRow icon="file_download_outlined" title="Экспорт операций" :subtitle="`CSV, раздел «${name}»`" @click="router.push('/export')" />
      <hr />
      <div class="section-header">Аккаунт</div>
      <SettingsRow icon="password_outlined" title="Сменить пароль" @click="ui.dialog(PasswordDialog)" />
      <SettingsRow icon="logout_rounded" title="Выйти из аккаунта" danger @click="logout" />
    </div>
  </ScreenPage>
</template>

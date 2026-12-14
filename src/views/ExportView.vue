<!-- export_screen.dart. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { api } from '../api';
import AppIcon from '../components/base/AppIcon.vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import SegmentedControl from '../components/base/SegmentedControl.vue';
import { daysInMonth, fromIso } from '../format';
import { messageOf, useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';

const session = useSessionStore();
const ui = useUiStore();
const whole = ref(false);
const loading = ref(false);
const csv = ref<string | null>(null);
const error = ref<string | null>(null);
const ranges = computed(() => [{ value: false, label: session.period }, { value: true, label: 'Весь раздел' }]);

async function load(): Promise<void> {
  const ledger_id = session.currentLedgerId;
  if (ledger_id === null) return;
  loading.value = true;
  csv.value = null;
  error.value = null;
  const bounds = whole.value
    ? {}
    : { date_from: `${session.period}-01`, date_to: `${session.period}-${daysInMonth(fromIso(`${session.period}-01`))}` };
  try {
    csv.value = await api.exportCsv({ ledger_id, ...bounds });
  } catch (e) {
    error.value = messageOf(e);
  }
  loading.value = false;
}

const copy = () =>
  navigator.clipboard.writeText(csv.value ?? '').then(
    () => ui.snackbar('CSV скопирован в буфер обмена'),
    () => ui.snackbar('Браузер не дал скопировать — выдели текст вручную', true),
  );
</script>

<template>
  <ScreenPage title="Экспорт операций" back>
    <div class="form-page">
      <b>Раздел «{{ session.currentLedger?.name ?? '' }}»</b>
      <SegmentedControl v-model="whole" :items="ranges" />
      <button type="button" class="btn filled wide" :disabled="loading" @click="load">
        <BaseSpinner v-if="loading" :size="16" /><AppIcon v-else name="file_download_outlined" :size="18" />Выгрузить CSV
      </button>
      <p v-if="error" class="error-text">{{ error }}</p>
      <template v-if="csv !== null">
        <div class="row">
          <span class="grow muted">Операций: {{ csv.trim().split('\n').length - 1 }}</span>
          <button type="button" class="btn text" @click="copy"><AppIcon name="content_copy" :size="18" />Копировать</button>
        </div>
        <pre class="csv">{{ csv }}</pre>
      </template>
    </div>
  </ScreenPage>
</template>

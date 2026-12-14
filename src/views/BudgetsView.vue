<!-- budgets_screen.dart. -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../components/base/AppIcon.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import SectionTitle from '../components/base/SectionTitle.vue';
import BudgetRow from '../components/BudgetRow.vue';
import LedgerSwitcher from '../components/LedgerSwitcher.vue';
import PeriodSwitcher from '../components/PeriodSwitcher.vue';
import { useFinanceStore } from '../stores/finance';
import { useSessionStore } from '../stores/session';
import type { TxType } from '../types';

const props = defineProps<{ active: boolean }>();
const session = useSessionStore();
const finance = useFinanceStore();
const router = useRouter();
const showAll = ref(false);

// При первом открытии вкладки данные перечитываются, как в приложении.
let opened = false;
watch(() => props.active, (active) => {
  if (!active || opened) return;
  opened = true;
  void session.refresh();
}, { immediate: true });

const used = computed(() => new Set([
  ...finance.budgets.map((b) => b.category_id),
  ...finance.recurringPlans.map((p) => p.category_id),
  ...finance.transactions.map((t) => t.category_id),
]));
const visible = computed(() => (showAll.value ? session.categories : session.categories.filter((c) => used.value.has(c.id))));
const hidden = computed(() => session.categories.length - visible.value.length);

const groups = computed(() =>
  ([['income', 'Ожидаемые доходы'], ['expense', 'Ожидаемые траты']] as [TxType, string][]).map(([type, title]) => ({
    type,
    title,
    rows: visible.value.filter((c) => c.type === type).map((category) => ({
      category,
      budget: finance.budgets.find((b) => b.category_id === category.id),
      plans: finance.recurringPlans.filter((p) => p.category_id === category.id),
    })),
  })));
</script>

<template>
  <ScreenPage title="Бюджет">
    <template #actions><LedgerSwitcher /><PeriodSwitcher /></template>
    <div class="budgets">
      <p class="muted">План на {{ session.period }}</p>
      <template v-for="group in groups" :key="group.type">
        <SectionTitle :title="group.title" />
        <div class="rows">
          <BudgetRow v-for="row in group.rows" :key="`${row.category.id}-${session.period}-${session.currentLedgerId}`" v-bind="row" />
        </div>
      </template>
      <button v-if="hidden > 0 || showAll" type="button" class="btn text wide" @click="showAll = !showAll">
        {{ showAll ? 'Показать только используемые в разделе' : `Показать все категории (${hidden} скрыто)` }}
      </button>
      <button type="button" class="btn outlined wide" @click="router.push('/categories')"><AppIcon name="tune" :size="18" />Настроить категории</button>
    </div>
  </ScreenPage>
</template>

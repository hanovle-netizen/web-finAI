<!-- dashboard_screen.dart. -->
<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../components/base/AppIcon.vue';
import BaseSpinner from '../components/base/BaseSpinner.vue';
import FabButton from '../components/base/FabButton.vue';
import ScreenPage from '../components/base/ScreenPage.vue';
import SectionTitle from '../components/base/SectionTitle.vue';
import StatCard from '../components/base/StatCard.vue';
import BalanceChart from '../components/charts/BalanceChart.vue';
import BudgetHoles from '../components/dashboard/BudgetHoles.vue';
import CategoryPie from '../components/dashboard/CategoryPie.vue';
import ComparisonCard from '../components/dashboard/ComparisonCard.vue';
import WiderTotals from '../components/dashboard/WiderTotals.vue';
import LedgerSwitcher from '../components/LedgerSwitcher.vue';
import NameDialog from '../components/overlays/NameDialog.vue';
import TransactionSheet from '../components/overlays/TransactionSheet.vue';
import PeriodSwitcher from '../components/PeriodSwitcher.vue';
import { money } from '../format';
import { useFinanceStore } from '../stores/finance';
import { useSessionStore } from '../stores/session';
import { useUiStore } from '../stores/ui';

const session = useSessionStore();
const finance = useFinanceStore();
const ui = useUiStore();
const router = useRouter();

const expenses = computed(() => finance.summary?.by_category.filter((c) => c.type === 'expense' && c.actual > 0) ?? []);
const projects = computed(() =>
  finance.projects.map((p) => ({ ...p, actual: finance.summary?.by_project.find((s) => s.project_id === p.id)?.actual ?? 0 })));

const newProject = () =>
  ui.dialog(NameDialog, { title: 'Новый проект', ok: 'Создать', hint: 'Например «Дом на сутки»', save: finance.createProject });
</script>

<template>
  <ScreenPage @refresh="session.refresh()">
    <template #title><LedgerSwitcher /></template>
    <template #actions><PeriodSwitcher /></template>

    <template v-if="!finance.summary">
      <div v-if="session.dataError" class="load-error">
        <AppIcon name="cloud_off_rounded" :size="48" color="var(--error)" />
        <b>Не удалось загрузить данные</b>
        <p class="muted small">{{ session.dataError }}</p>
        <button type="button" class="btn filled" @click="session.reloadLedgerData()"><AppIcon name="refresh" :size="18" />Повторить</button>
      </div>
      <div v-else class="center fill"><BaseSpinner /></div>
    </template>

    <div v-else class="dashboard">
      <div class="two">
        <StatCard label="Доход" :value="money(finance.summary.total_income)" color="var(--income)" icon="trending_up_rounded" />
        <StatCard label="Расход" :value="money(finance.summary.total_expense)" color="var(--expense)" icon="trending_down_rounded" />
      </div>
      <div class="gap-12">
        <StatCard
          label="Баланс за месяц" :value="money(finance.summary.balance)"
          :color="finance.summary.balance >= 0 ? 'var(--income)' : 'var(--expense)'" icon="account_balance_wallet_outlined"
        />
      </div>
      <button type="button" class="history-row" @click="router.push('/history')">
        <AppIcon name="receipt_long_outlined" :size="20" /><span class="grow">Вся история операций</span><AppIcon name="chevron_right_rounded" />
      </button>
      <BudgetHoles v-if="finance.budgetHoles?.holes.length" :holes="finance.budgetHoles.holes" />
      <div class="gap-20"><WiderTotals /></div>
      <div class="gap-24">
        <ComparisonCard v-if="finance.spendingComparison && finance.spendingComparison.months_compared > 0" :data="finance.spendingComparison" />
      </div>
      <div class="gap-24">
        <SectionTitle title="Динамика баланса" />
        <div class="gap-12"><BalanceChart :points="finance.timeseries" /></div>
      </div>
      <div class="gap-24">
        <SectionTitle title="Расходы по категориям">
          <button type="button" class="btn text" @click="router.push('/history')">Показать всё</button>
        </SectionTitle>
        <div class="gap-12">
          <CategoryPie v-if="expenses.length" :stats="expenses" />
          <p v-else class="center pad">Пока нет расходов за этот месяц</p>
        </div>
      </div>
      <div class="gap-24">
        <SectionTitle title="Проекты">
          <button type="button" class="btn text" @click="newProject"><AppIcon name="add" :size="18" />Новый</button>
        </SectionTitle>
        <div class="gap-12">
          <p v-if="!projects.length" class="muted">Пока нет проектов в этом разделе</p>
          <button v-for="p in projects" :key="p.id" type="button" class="card tile-row" @click="router.push(`/history?project=${p.id}`)">
            <AppIcon name="folder_outlined" color="var(--seed)" />
            <span class="grow body-large">{{ p.name }}</span>
            <b :style="{ color: `var(--${p.actual >= 0 ? 'income' : 'expense'})` }">{{ p.actual >= 0 ? '+' : '' }}{{ p.actual.toFixed(0) }} ₽</b>
          </button>
        </div>
      </div>
    </div>
  </ScreenPage>
  <FabButton @click="ui.sheet(TransactionSheet)" />
</template>

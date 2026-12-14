// Пять вкладок живут всегда, остальные экраны открываются поверх них.
import { createRouter, type RouteRecordRaw, type RouterHistory } from 'vue-router';
import BankView from './views/BankView.vue';
import BoardView from './views/BoardView.vue';
import CategoriesView from './views/CategoriesView.vue';
import ExportView from './views/ExportView.vue';
import HistoryView from './views/HistoryView.vue';
import LedgersView from './views/LedgersView.vue';
import MemoryView from './views/MemoryView.vue';
import NotesView from './views/NotesView.vue';
import ProjectsView from './views/ProjectsView.vue';
import RecurringView from './views/RecurringView.vue';

export const TABS = [
  { path: 'dashboard', icon: 'bar_chart_rounded', label: 'Дашборд' },
  { path: 'calendar', icon: 'calendar_month_rounded', label: 'Календарь' },
  { path: 'chat', icon: 'smart_toy_outlined', label: 'ИИ-чат' },
  { path: 'budget', icon: 'pie_chart_outline_rounded', label: 'Бюджет' },
  { path: 'settings', icon: 'settings_outlined', label: 'Настройки' },
];

const SUBPAGES = {
  history: HistoryView, categories: CategoriesView, ledgers: LedgersView, projects: ProjectsView, notes: NotesView,
  board: BoardView, recurring: RecurringView, memory: MemoryView, export: ExportView, bank: BankView,
};

/** Вкладки рисует TabShell, самому маршруту показывать нечего. */
const Empty = { render: () => null };

const routes: RouteRecordRaw[] = [
  ...TABS.map((t, tab) => ({ path: `/${t.path}`, component: Empty, meta: { tab } })),
  ...Object.entries(SUBPAGES).map(([path, component]) => ({ path: `/${path}`, component, meta: { subpage: path } })),
  { path: '/:rest(.*)*', component: Empty },
];

export const createAppRouter = (history: RouterHistory) => createRouter({ history, routes });

// home_shell.dart: пять вкладок и изогнутая нижняя панель.
import { h, svg, type Child } from '../dom';
import { icon } from '../ui/icons';
import { budgetsScreen } from './budgets';
import { calendarScreen } from './calendar';
import { chatScreen } from './chat';
import { dashboardScreen } from './dashboard';
import { settingsScreen } from './settings';

export const TABS = [
  { path: 'dashboard', icon: 'bar_chart_rounded', label: 'Дашборд', view: dashboardScreen },
  { path: 'calendar', icon: 'calendar_month_rounded', label: 'Календарь', view: calendarScreen },
  { path: 'chat', icon: 'smart_toy_outlined', label: 'ИИ-чат', view: chatScreen },
  { path: 'budget', icon: 'pie_chart_outline_rounded', label: 'Бюджет', view: budgetsScreen },
  { path: 'settings', icon: 'settings_outlined', label: 'Настройки', view: settingsScreen },
];

/** Вырез в панели — те же кривые, что в пакете curved_navigation_bar (ширина панели = 1). */
const NOTCH = 'M-1 0L-0.1 0C0.04 3.3 0 39.6 0.1 39.6C0.2 39.6 0.16 3.3 0.3 0L2 0L2 66L-1 66Z';

function navBar(index: number): HTMLElement {
  return h('nav', { class: 'nav' },
    svg('svg', { class: 'nav-shape', viewBox: '-1 0 3 66', preserveAspectRatio: 'none', style: `transform:translateX(${(index * 20) / 3}%)` },
      svg('path', { d: NOTCH })),
    h('span', { class: 'nav-circle', style: `left:calc(${index * 20 + 10}% - 21px)` }),
    TABS.map((tab, i) =>
      h('a', {
        href: `#/${tab.path}`, class: i === index ? 'active' : '', title: tab.label, 'aria-label': tab.label,
        'aria-current': i === index ? 'page' : undefined,
      }, icon(tab.icon, { size: 26 }))),
  );
}

export function shell(index: number): Child {
  return [
    h('div', { class: 'panes', key: 'panes' },
      // Все вкладки живут одновременно, поэтому каждая помнит свою прокрутку.
      TABS.map((tab, i) => h('section', { class: `pane${i === index ? ' active' : ''}`, key: tab.path }, tab.view()))),
    navBar(index),
  ];
}

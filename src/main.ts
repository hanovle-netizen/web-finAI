import 'material-icons/iconfont/filled.css';
import 'material-icons/iconfont/outlined.css';
import 'material-icons/iconfont/round.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import './styles.css';

import { h, morphChildren, type Child } from './dom';
import { render, setRenderer } from './render';
import { onBudgetsOpen } from './screens/budgets';
import { connectionErrorScreen, loginScreen } from './screens/login';
import { shell, TABS } from './screens/shell';
import { init, state } from './state';
import { spinner } from './ui/common';
import { closeAll, overlayView } from './ui/overlay';

const app = document.getElementById('app') as HTMLElement;
const dark = window.matchMedia('(prefers-color-scheme: dark)');

const route = () => location.hash.replace(/^#\/?/, '').split('?')[0] ?? '';

let tab = 0;
let wasAuthenticated = false;
let lastChatKey = '';
const opened = new Set<string>();

function view(): Child {
  if (!state.initialized) return h('div', { class: 'center fill', key: 'boot' }, spinner());
  if (!state.authenticated) return state.initError !== null ? connectionErrorScreen() : loginScreen();
  const found = TABS.findIndex((t) => t.path === route());
  if (found >= 0) tab = found;
  const path = (TABS[tab] as (typeof TABS)[number]).path;
  if (!opened.has(path)) {
    opened.add(path);
    if (path === 'budget') queueMicrotask(onBudgetsOpen);
  }
  return shell(tab);
}

setRenderer(() => {
  const theme = state.themeMode === 'system' ? (dark.matches ? 'dark' : 'light') : state.themeMode;
  document.documentElement.dataset.theme = theme;

  if (wasAuthenticated && !state.authenticated) {
    opened.clear();
    tab = 0;
    history.replaceState(null, '', location.pathname);
    closeAll();
  }
  wasAuthenticated = state.authenticated;

  const next = document.createElement('div');
  next.append(h('template', { key: 'start' }));
  const add = (child: Child): void => {
    if (Array.isArray(child)) child.forEach(add);
    else if (child instanceof Node) next.append(child);
  };
  add(view());
  add(overlayView());
  morphChildren(app, next);

  for (const el of app.querySelectorAll<HTMLElement & { __focused?: boolean }>('[autofocus]')) {
    if (!el.__focused) {
      el.__focused = true;
      el.focus();
    }
  }

  // Новое сообщение — чат прокручивается вниз; подгрузка старых прокрутку не трогает.
  const list = document.getElementById('chat-list');
  const key = state.chatMessages.at(-1)?.key ?? '';
  if (list && key !== lastChatKey && tab === 2) {
    lastChatKey = key;
    list.scrollTop = list.scrollHeight;
  }
});

dark.addEventListener('change', render);
window.addEventListener('resize', render);
window.addEventListener('hashchange', () => {
  closeAll();
  render();
});

render();
void init();

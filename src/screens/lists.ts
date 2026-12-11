// projects_screen.dart и ledgers_screen.dart.
import { api } from '../api';
import { h, type Child } from '../dom';
import { whole } from '../format';
import { render } from '../render';
import {
  createProject, currentLedger, deleteLedger, deleteProject, messageOf, renameLedger, state, switchLedger, updateProject,
} from '../state';
import type { Ledger, LedgerContents, Project } from '../types';
import { addButton, backBar, emptyState, iconButton, ledgerIcon, nameDialog, page } from '../ui/common';
import { icon } from '../ui/icons';
import { confirmDialog, snackbar } from '../ui/overlay';

const PROJECT_HINT = 'Например «Дом на сутки»';

const editProject = (project?: Project) =>
  nameDialog(project ? 'Переименовать проект' : 'Новый проект', project?.name ?? '', project ? 'Сохранить' : 'Создать',
    (name) => (project ? updateProject(project.id, name) : createProject(name)), PROJECT_HINT);

async function archive(project: Project): Promise<void> {
  const yes = await confirmDialog({
    title: `Убрать проект «${project.name}»?`,
    text: 'Проект скроется из списков и форм. Операции, которые к нему привязаны, останутся на месте.',
    ok: 'Убрать',
  });
  if (yes) await deleteProject(project.id);
}

export function projectsScreen(): Child {
  const name = currentLedger()?.name ?? '';
  return [
    page(backBar('Проекты'),
      h('div', { class: 'with-fab' },
        h('p', { class: 'subtitle-center' }, `Раздел «${name}»`),
        state.projects.length
          ? state.projects.map((p) =>
              h('div', { class: 'list-tile', key: `p${p.id}` },
                icon('folder_outlined', { color: 'var(--seed)' }),
                h('button', { class: 'grow tile-main', onclick: () => { location.hash = `#/history?project=${p.id}`; } },
                  h('span', { class: 'body-large' }, p.name)),
                iconButton('edit_outlined', 'Переименовать', () => editProject(p)),
                iconButton('archive_outlined', 'Убрать проект', () => void archive(p), { class: 'icon-btn danger-text' })))
          : emptyState('В этом разделе пока нет проектов.', h('br'), 'Проект — это объект внутри раздела, например «Дом на сутки».'))),
    addButton(() => editProject(), 'Новый проект'),
  ];
}

// Итог месяца по каждому разделу: без него пришлось бы открывать их по одному.
const balances = new Map<number, number>();
let loading = false;

export function enterLedgers(): void {
  balances.clear();
  loading = true;
  void Promise.all(
    state.ledgers.map((l) =>
      api.summary(l.id, state.period).then((s) => balances.set(l.id, s.balance), () => undefined)),
  ).then(() => {
    loading = false;
    render();
  });
}

function parts(c: LedgerContents): string[] {
  const rows: [number, string][] = [
    [c.transactions, 'операций'], [c.notes, 'заметок'], [c.budgets, 'планов'], [c.recurring_plans, 'регулярных платежей'],
    [c.recurring_tasks, 'повторяющихся задач'], [c.projects, 'проектов'], [c.chat_messages, 'сообщений в чате'],
  ];
  return rows.filter(([n]) => n > 0).map(([n, label]) => `${label}: ${n}`);
}

async function removeLedger(ledger: Ledger): Promise<void> {
  let list: string[];
  try {
    list = parts(await api.ledgerContents(ledger.id));
  } catch (e) {
    snackbar(messageOf(e), true);
    return;
  }
  const yes = await confirmDialog({
    title: `Удалить раздел «${ledger.name}»?`,
    text: list.length
      ? `Вместе с разделом безвозвратно удалится:\n${list.map((p) => `• ${p}`).join('\n')}\n\nОтменить это будет нельзя.`
      : 'Раздел пустой — удаляем без последствий.',
    ok: 'Удалить',
  });
  if (yes) await deleteLedger(ledger.id, list.length > 0);
}

async function openMemory(ledger: Ledger): Promise<void> {
  // Память привязана к открытому разделу, поэтому сначала переключаемся на него.
  if (ledger.id !== state.currentLedgerId) await switchLedger(ledger.id);
  location.hash = '#/memory';
}

export function ledgersScreen(): Child {
  return page(backBar('Разделы'),
    h('div', null,
      h('p', { class: 'hint' }, 'Каждый раздел — отдельная книга учёта: свой баланс, бюджет, календарь и чат с ассистентом.'),
      state.ledgers.map((l) => {
        const balance = balances.get(l.id);
        const subtitle = [
          l.is_default ? 'по умолчанию' : '',
          l.id === state.currentLedgerId ? 'открыт сейчас' : '',
          loading ? '...' : balance !== undefined ? `за месяц: ${balance >= 0 ? '+' : ''}${whole(balance)} ₽` : '',
        ].filter(Boolean).join(' · ');
        return h('div', { class: 'list-tile', key: `l${l.id}` },
          icon(ledgerIcon(l.kind), { size: 22 }),
          h('span', { class: 'grow' }, h('span', { class: 'body-large' }, l.name), h('span', { class: 'sub' }, subtitle)),
          iconButton('psychology_outlined', 'Память ассистента', () => void openMemory(l)),
          iconButton('edit_outlined', 'Переименовать', () =>
            nameDialog('Переименовать раздел', l.name, 'Сохранить', (name) => renameLedger(l.id, name))),
          l.is_default ? null : iconButton('delete_outline', 'Удалить раздел', () => void removeLedger(l), { class: 'icon-btn danger-text' }));
      })));
}

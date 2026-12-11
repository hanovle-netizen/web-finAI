// settings_screen.dart.
import { h, type Child } from '../dom';
import { render } from '../render';
import { changePassword, currentLedger, logout, setThemeMode, state, type ThemeMode } from '../state';
import { appBar, field, page, segmented, spinner } from '../ui/common';
import { icon } from '../ui/icons';
import { confirmDialog, dialog, snackbar } from '../ui/overlay';

function row(glyph: string, title: string, subtitle: string | null, onclick: () => void, danger = false): HTMLElement {
  return h('button', { class: `list-tile${danger ? ' danger-text' : ''}`, onclick },
    icon(glyph),
    h('span', { class: 'grow' }, h('span', { class: 'body-large' }, title), subtitle !== null ? h('span', { class: 'sub' }, subtitle) : null),
    danger ? null : icon('chevron_right'),
  );
}

const section = (title: string) => h('div', { class: 'section-header' }, title);
const go = (hash: string) => () => {
  location.hash = hash;
};

function passwordDialog(): void {
  const form = { current: '', next: '', error: null as string | null, saving: false };
  dialog((close) => {
    const submit = async () => {
      // Сервер требует не короче 8 символов.
      if (!form.current || form.next.length < 8) {
        form.error = 'Новый пароль должен быть не короче 8 символов';
        render();
        return;
      }
      form.saving = true;
      form.error = null;
      render();
      if (await changePassword(form.current, form.next)) {
        close();
        snackbar('Пароль изменён');
      } else {
        form.saving = false;
        form.error = state.lastFailure ?? 'Не удалось сменить пароль';
        render();
      }
    };
    return [
      h('h2', { class: 'dialog-title' }, 'Сменить пароль'),
      field({ label: 'Текущий пароль', value: form.current, type: 'password', autofocus: true, onInput: (v) => (form.current = v) }),
      field({ label: 'Новый пароль', value: form.next, type: 'password', onInput: (v) => (form.next = v) }),
      form.error ? h('p', { class: 'error-text' }, form.error) : null,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn text', onclick: close }, 'Отмена'),
        h('button', { class: 'btn filled', disabled: form.saving, onclick: () => void submit() }, form.saving ? spinner(18) : 'Сохранить')),
    ];
  });
}

async function confirmLogout(): Promise<void> {
  const yes = await confirmDialog({
    title: 'Выйти из аккаунта?',
    text: 'Данные останутся на сервере. Для входа снова понадобится логин и пароль.',
    ok: 'Выйти',
  });
  if (yes) logout();
}

export function settingsScreen(): Child {
  const name = currentLedger()?.name ?? '';
  const body = h('div', { class: 'settings' },
    section('Справочники'),
    row('label_outline', 'Категории', `${state.categories.length} шт. · общие для всех разделов`, go('#/categories')),
    row('account_balance_wallet_outlined', 'Разделы', state.ledgers.map((l) => l.name).join(' · '), go('#/ledgers')),
    row('folder_outlined', 'Проекты',
      state.projects.length ? `${state.projects.length} шт. в разделе «${name}»` : `Нет проектов в разделе «${name}»`, go('#/projects')),
    h('hr'),
    section('ИИ-ассистент'),
    row('psychology_outlined', 'Память ассистента', `Раздел «${name}»`, go('#/memory')),
    currentLedger()?.kind === 'business'
      ? [h('hr'), section('Банк'), row('account_balance_outlined', 'Синхронизация с банком', 'T-Бизнес · подтягивает операции на разбор', go('#/bank'))]
      : null,
    h('hr'),
    section('Внешний вид'),
    h('div', { class: 'theme-row' },
      segmented<ThemeMode>(
        [
          { value: 'light', label: 'Светлая', icon: 'light_mode_outlined' },
          { value: 'dark', label: 'Тёмная', icon: 'dark_mode_outlined' },
          { value: 'system', label: 'Системная', icon: 'brightness_auto_outlined' },
        ],
        state.themeMode,
        setThemeMode,
      )),
    h('hr'),
    section('Данные'),
    row('file_download_outlined', 'Экспорт операций', `CSV, раздел «${name}»`, go('#/export')),
    h('hr'),
    section('Аккаунт'),
    row('password_outlined', 'Сменить пароль', null, passwordDialog),
    row('logout_rounded', 'Выйти из аккаунта', null, () => void confirmLogout(), true),
  );
  return page(appBar('Настройки'), body);
}

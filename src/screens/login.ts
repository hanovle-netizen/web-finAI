// login_screen.dart и connection_error_screen.dart.
import { h, type Child } from '../dom';
import { render } from '../render';
import { logout, retryInit, signIn, state } from '../state';
import { field, spinner } from '../ui/common';
import { icon } from '../ui/icons';

const form = { username: '', password: '', register: false };
let retrying = false;

export function loginScreen(): Child {
  const submit = (e: Event) => {
    e.preventDefault();
    const username = form.username.trim();
    if (!username || !form.password) return;
    void signIn(username, form.password, form.register).then(() => {
      if (state.authenticated) form.password = '';
    });
  };
  return h('main', { class: 'scroll centered', key: 'login' },
    h('form', { class: 'auth', onsubmit: submit },
      h('img', { class: 'app-icon', src: './app_icon.png', alt: 'СчитAI', width: 96, height: 96 }),
      h('p', { class: 'muted center' }, form.register ? 'Создай личный аккаунт' : 'Войди в свой аккаунт'),
      field({
        label: 'Логин', value: form.username, prefixIcon: 'person_outline', autocomplete: 'username',
        onInput: (v) => (form.username = v),
      }),
      field({
        label: 'Пароль', value: form.password, prefixIcon: 'lock_outline', type: 'password',
        autocomplete: form.register ? 'new-password' : 'current-password', onInput: (v) => (form.password = v),
      }),
      state.authError ? h('p', { class: 'error-text', role: 'alert' }, state.authError) : null,
      h('button', { class: 'btn filled auth-main', type: 'submit', disabled: state.loading },
        state.loading ? spinner(20) : form.register ? 'Зарегистрироваться' : 'Войти'),
      h('button', {
        class: 'btn text', type: 'button',
        onclick: () => { form.register = !form.register; render(); },
      }, form.register ? 'У меня уже есть аккаунт' : 'Первый раз — создать аккаунт'),
    ),
  );
}

export function connectionErrorScreen(): Child {
  const retry = () => {
    retrying = true;
    render();
    void retryInit().then(() => {
      retrying = false;
      render();
    });
  };
  return h('main', { class: 'scroll centered', key: 'offline' },
    h('div', { class: 'auth' },
      icon('cloud_off_rounded', { size: 56, color: 'var(--primary)', class: 'center' }),
      h('h2', { class: 'headline center' }, 'Нет связи с сервером'),
      h('p', { class: 'muted center' },
        'Ты не разлогинен — приложение просто не достучалось до бэкенда. Проверь, что сервер запущен, и попробуй снова.'),
      state.initError ? h('p', { class: 'error-text center small' }, state.initError) : null,
      h('button', { class: 'btn filled auth-main', onclick: retry, disabled: retrying }, retrying ? spinner(20) : 'Повторить'),
      h('button', { class: 'btn text', onclick: logout, disabled: retrying }, 'Выйти из аккаунта'),
    ),
  );
}

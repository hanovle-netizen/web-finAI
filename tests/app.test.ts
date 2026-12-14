import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, getToken } from '../src/api';
import { useSessionStore } from '../src/stores/session';
import * as f from './fixtures';
import { body, click, fill, find, layerCount, mountApp, pane, settle, stubApi, subpage, text, top } from './helpers';
import { media } from './setup';

let server: ReturnType<typeof stubApi>;
beforeEach(() => (server = stubApi()));

describe('вход', () => {
  it('форма входа, регистрация и ошибка', async () => {
    await mountApp('/dashboard', { authenticated: false });
    expect(text()).toContain('Войди в свой аккаунт');
    await body().find('form').trigger('submit');
    expect(server.login).not.toHaveBeenCalled();
    server.login!.mockRejectedValue(new ApiError('Неверный пароль', 401));
    await fill('Логин', 'demo');
    await fill('Пароль', 'bad');
    await body().find('form').trigger('submit');
    await settle();
    expect(body().find('[role=alert]').text()).toBe('Неверный пароль');
    await click('button', 'Первый раз — создать аккаунт');
    expect(text()).toContain('Создай личный аккаунт');
    await body().find('form').trigger('submit');
    await settle();
    expect(server.register).toHaveBeenCalledWith('demo', 'bad');
    expect(text()).toContain('Баланс за месяц');
  });

  it('нет связи: повтор и выход', async () => {
    server.ledgers!.mockRejectedValue(new ApiError('Нет сети', 0));
    await mountApp();
    expect(text()).toContain('Нет связи с сервером');
    await click('button', 'Повторить');
    expect(text()).toContain('Нет сети');
    await click('button', 'Выйти из аккаунта');
    expect(text()).toContain('Войди в свой аккаунт');
    expect(getToken()).toBeNull();
  });

  it('пока идёт запуск, виден индикатор', async () => {
    server.ledgers!.mockReturnValue(new Promise(() => {}));
    const { wrapper } = await mountApp('/dashboard', { wait: false });
    expect(wrapper.find('.center.fill .spinner').exists()).toBe(true);
  });
});

describe('дашборд', () => {
  it('цифры, дыры бюджета, сравнение, проекты', async () => {
    const { router } = await mountApp();
    for (const part of ['Доход', 'Баланс за месяц', 'Дыры в бюджете · 1', 'Траты ниже среднего', 'Ремонт', '-1500 ₽']) expect(text()).toContain(part);
    await click('button', 'Дыры в бюджете', pane());
    expect(pane().find('.collapse').classes()).not.toContain('open');
    await click('.legend-row', 'Продукты', pane());
    expect(router.currentRoute.value.fullPath).toBe('/history?category=1');
  });

  it('переходы в историю и новый проект', async () => {
    const { router } = await mountApp();
    await click('.tile-row', 'Ремонт', pane());
    expect(router.currentRoute.value.fullPath).toBe('/history?project=4');
    await router.push('/dashboard');
    await click('.history-row', '', pane());
    expect(router.currentRoute.value.path).toBe('/history');
    await router.push('/dashboard');
    await click('button', 'Показать всё', pane());
    await router.push('/dashboard');
    await click('button', 'Новый', pane());
    await click('button', 'Создать');
    expect(server.createProject).not.toHaveBeenCalled();
    await fill('Название', 'Дача');
    await click('button', 'Создать');
    expect(server.createProject).toHaveBeenCalledWith(1, 'Дача');
    expect(layerCount()).toBe(0);
  });

  it('итоги за квартал и год складываются по месяцам', async () => {
    await mountApp();
    await click('.segmented button', 'Кв.', pane());
    expect(text()).toContain('Доход за квартал');
    expect(pane().text().replace(/\s/g, ' ')).toContain('240 000 ₽');
    server.summary!.mockRejectedValue(new Error());
    await click('.segmented button', 'Год', pane());
    expect(text()).toContain('Доход за год');
    await click('.segmented button', '—', pane());
    expect(text()).not.toContain('Доход за год');
  });

  it('смена месяца стрелками и через шторку', async () => {
    await mountApp();
    await click('button', 'Предыдущий месяц', pane());
    expect(pane().find('.period-label').text()).toContain('ноябрь');
    await click('button', 'Следующий месяц', pane());
    await click('.period-label', '', pane());
    await click('button', 'Предыдущий год');
    await click('button', 'Следующий год');
    await click('.month-cell', 'Окт');
    expect(pane().find('.period-label').text()).toContain('октябрь');
  });

  it('выбор раздела и новый раздел', async () => {
    await mountApp();
    await click('.ledger-switcher', '', pane());
    await click('.menu-item', 'ИП');
    expect(useSessionStore().currentLedgerId).toBe(2);
    await click('.ledger-switcher', '', pane());
    await click('.menu-item', 'Новый раздел');
    await click('button', 'Создать');
    await fill('Название', 'Дача');
    await click('.segmented button', 'Личное');
    await click('button', 'Создать');
    expect(server.createLedger).toHaveBeenCalledWith('Дача', 'personal');
  });

  it('ошибка загрузки и повтор', async () => {
    const { wrapper } = await mountApp();
    server.summary!.mockRejectedValue(new Error('сбой статистики'));
    await useSessionStore().switchLedger(2);
    await settle();
    expect(wrapper.text()).toContain('Не удалось загрузить данные');
    server.summary!.mockResolvedValue(f.summary());
    await click('button', 'Повторить', pane());
    expect(text()).toContain('Баланс за месяц');
  });

  it('потянуть вниз — обновить', async () => {
    await mountApp();
    server.summary!.mockClear();
    const scroll = pane().find('main');
    await scroll.trigger('pointerdown', { pointerType: 'touch', clientY: 0 });
    await scroll.trigger('pointerup', { clientY: 200 });
    await scroll.trigger('scroll');
    await settle();
    expect(server.summary).toHaveBeenCalled();
  });

  it('пустой месяц', async () => {
    server.summary!.mockResolvedValue(f.summary({ by_category: [], balance: -1 }));
    server.projects!.mockResolvedValue([]);
    await mountApp();
    expect(text()).toContain('Пока нет расходов за этот месяц');
    expect(text()).toContain('Пока нет проектов в этом разделе');
  });
});

describe('операция', () => {
  it('добавление с выбором категории, проекта и даты', async () => {
    await mountApp();
    await click('.fab', '', pane());
    await click('button', 'Сохранить');
    expect(server.createTransaction).not.toHaveBeenCalled();
    await fill('Сумма', '12,5');
    await fill('Комментарий (необязательно)', ' кофе ');
    await click('.picker-body', 'Категория');
    await click('.menu-item', 'Транспорт');
    await click('.picker-body', 'Проект');
    await click('.menu-item', 'Ремонт');
    await click('.picker-body', 'Дата');
    await click('.day', '10');
    await click('button', 'ОК');
    await click('button', 'Сохранить');
    expect(server.createTransaction).toHaveBeenCalledWith(
      { ledger_id: 1, amount: 12.5, type: 'expense', category_id: 2, project_id: 4, date: '2026-12-10', description: 'кофе' });
    expect(layerCount()).toBe(0);
  });

  it('доход; ошибка остаётся в шторке', async () => {
    server.createTransaction!.mockRejectedValue(new Error('Слишком много'));
    await mountApp();
    await click('.fab', '', pane());
    await click('.pill button', 'Доход');
    await fill('Сумма', '100');
    await click('button', 'Сохранить');
    expect(top().find('.error-text').text()).toBe('Слишком много');
    expect(layerCount()).toBe(1);
  });

  it('правка и удаление с подтверждением', async () => {
    await mountApp('/calendar');
    await click('.list-card', 'молоко', pane());
    await fill('Сумма', '600');
    await click('button', 'Сохранить');
    expect(server.updateTransaction).toHaveBeenCalledWith(10, expect.objectContaining({ amount: 600 }));
    await click('.list-card', 'молоко', pane());
    await click('button', 'Удалить операцию');
    await click('button', 'Отмена');
    expect(server.deleteTransaction).not.toHaveBeenCalled();
    await click('button', 'Удалить операцию');
    await click('.btn.danger', 'Удалить');
    expect(server.deleteTransaction).toHaveBeenCalledWith(10);
    expect(layerCount()).toBe(0);
  });

  it('Escape и нажатие мимо закрывают слой', async () => {
    await mountApp();
    await click('.fab', '', pane());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(layerCount()).toBe(0);
    await click('.fab', '', pane());
    await body().find('.layer').trigger('click');
    expect(layerCount()).toBe(0);
  });
});

describe('календарь', () => {
  it('план, повторяющаяся задача, заметки, выполненные и без даты', async () => {
    await mountApp('/calendar');
    for (const part of ['Ожидается: Проездной', 'Полить цветы', 'Купить подарок', 'Выполнено · 1', 'Без даты · 1']) expect(pane().text()).toContain(part);
    await click('.done-head', '', pane());
    expect(pane().text()).toContain('Оплатить свет');
    await pane().find('input[type=checkbox]').setValue(true);
    await settle();
    expect(server.materializeRecurringTask).toHaveBeenCalledWith(8, '2026-12-14', 'done');
  });

  it('флажок задачи и правка заметки', async () => {
    await mountApp('/calendar');
    await find('.list-card', 'Сдать отчёт', pane()).find('input').setValue(true);
    await settle();
    expect(server.updateNote).toHaveBeenCalledWith(21, { status: 'done' });
    await click('.list-card', 'Сдать отчёт', pane());
    await click('.chip', 'В работе');
    await click('.chip', 'Без приоритета');
    await click('.chip', 'Низкий');
    await click('button', 'Сохранить');
    expect(server.updateNote).toHaveBeenLastCalledWith(21, expect.objectContaining({ status: 'in_progress', priority: 'low', time: '10:00' }));
    await click('.list-card', 'Сдать отчёт', pane());
    await click('button', 'Удалить задачу');
    await click('.btn.danger', 'Удалить');
    expect(server.deleteNote).toHaveBeenCalledWith(21);
  });

  it('новая задача: дата и время выбираются и убираются', async () => {
    await mountApp('/calendar');
    await click('button', 'Заметка', pane());
    await click('button', 'Сохранить');
    expect(server.createNote).not.toHaveBeenCalled();
    await click('.pill button', 'Задача');
    await fill('Что нужно сделать', 'Позвонить');
    await click('.picker-body', 'Время');
    await top().find('[aria-label=Часы]').setValue('31');
    await top().find('[aria-label=Минуты]').setValue('5');
    await click('button', 'ОК');
    expect(top().text()).toContain('23:05');
    await click('button', 'Убрать время');
    await click('button', 'Убрать дату');
    expect(top().text()).toContain('Без даты');
    await click('.picker-body', 'Дата');
    await click('button', 'ОК');
    server.createNote!.mockRejectedValueOnce(new Error('не сохранилось'));
    await click('button', 'Сохранить');
    expect(top().text()).toContain('не сохранилось');
    await click('button', 'Сохранить');
    expect(server.createNote).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Позвонить', is_task: true, date: '2026-12-14', time: null }));
  });

  it('подтверждение и удаление регулярного платежа', async () => {
    await mountApp('/calendar');
    await click('button', 'Подтвердить списание', pane());
    await click('button', 'Сохранить');
    expect(server.createTransaction).toHaveBeenCalledWith(expect.objectContaining({ amount: 299, category_id: 2 }));
    await find('.list-card', 'Ожидается', pane()).trigger('contextmenu');
    await click('.btn.danger', 'Удалить');
    expect(server.deleteRecurringPlan).toHaveBeenCalledWith(7);
  });

  it('другой день и переходы из шапки', async () => {
    const { router } = await mountApp('/calendar');
    await click('.day', '2', pane());
    expect(pane().text()).toContain('02.12.2026');
    await click('.day.outside', '', pane());
    expect(useSessionStore().period).toBe('2026-11');
    await click('.month-head button', 'Следующий месяц', pane());
    expect(useSessionStore().period).toBe('2026-12');
    await click('button', 'Доска задач', pane());
    expect(router.currentRoute.value.path).toBe('/board');
    await router.push('/calendar');
    await click('button', 'Все заметки', pane());
    await router.push('/calendar');
    await click('button.btn.text', 'Все заметки', pane());
    expect(router.currentRoute.value.path).toBe('/notes');
    await router.push('/calendar');
    await click('.fab', '', pane());
    expect(layerCount()).toBe(1);
  });
});

describe('бюджет', () => {
  const input = () => pane().find<HTMLInputElement>('input[aria-label="План: Продукты"]');

  it('правка, удаление пустым полем и отсутствие лишних запросов', async () => {
    await mountApp('/budget');
    expect(input().element.value).toBe('10000');
    await input().trigger('blur');
    expect(server.upsertBudget).not.toHaveBeenCalled();
    await input().setValue('abc');
    await input().trigger('blur');
    await input().setValue('2750');
    await input().trigger('keydown', { key: 'Enter' });
    await input().trigger('blur');
    await settle();
    expect(server.upsertBudget).toHaveBeenCalledWith(expect.objectContaining({ category_id: 1, planned_amount: 2750 }));
    await input().setValue('');
    await input().trigger('blur');
    await settle();
    expect(server.deleteBudget).toHaveBeenCalledWith(5);
  });

  it('показ всех категорий и переход к настройке', async () => {
    server.transactions!.mockResolvedValue([]);
    const { router } = await mountApp('/budget');
    await click('button', 'Показать все категории (1 скрыто)', pane());
    expect(pane().findAll('.budget-row')).toHaveLength(3);
    await click('button', 'Показать только используемые', pane());
    await click('button', 'Настроить категории', pane());
    expect(router.currentRoute.value.path).toBe('/categories');
  });

  it('регулярные платежи категории', async () => {
    await mountApp('/budget');
    await click('.budget-name', 'Транспорт', pane());
    expect(top().text()).toContain('Каждое 14 число');
    await click('.list-card', 'Проездной');
    await fill('Сумма', '350');
    await click('button', 'Сохранить');
    expect(server.updateRecurringPlan).toHaveBeenCalledWith(7, { amount: 350, day_of_month: 14, description: 'Проездной' });
    await click('button', 'Новый регулярный платёж');
    await fill('Сумма', '99');
    await fill('Число месяца (1-31)', '45');
    await click('button', 'Добавить');
    expect(server.upsertRecurringPlan).not.toHaveBeenCalled();
    await fill('Число месяца (1-31)', '5');
    await click('button', 'Добавить');
    expect(server.upsertRecurringPlan).toHaveBeenCalledWith(expect.objectContaining({ amount: 99, day_of_month: 5 }));
    await click('button', 'Удалить платёж');
    await click('.btn.danger', 'Удалить');
    expect(server.deleteRecurringPlan).toHaveBeenCalledWith(7);
  });
});

describe('настройки', () => {
  it('тема, переходы и банк только у бизнеса', async () => {
    const { router } = await mountApp('/settings');
    await click('.segmented button', 'Тёмная', pane());
    expect(document.documentElement.dataset.theme).toBe('dark');
    await click('.segmented button', 'Системная', pane());
    media.dark = true;
    media.listeners.forEach((fn) => fn({ matches: true }));
    await settle();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(pane().text()).not.toContain('Синхронизация с банком');
    for (const [row, path] of [['Категории', '/categories'], ['Разделы', '/ledgers'], ['Проекты', '/projects'], ['Память ассистента', '/memory'], ['Экспорт операций', '/export']]) {
      await router.push('/settings');
      await click('.list-tile', row!, pane());
      expect(router.currentRoute.value.path).toBe(path);
    }
    await router.push('/settings');
    await useSessionStore().switchLedger(2);
    await settle();
    await click('.list-tile', 'Синхронизация с банком', pane());
    expect(router.currentRoute.value.path).toBe('/bank');
  });

  it('смена пароля', async () => {
    await mountApp('/settings');
    await click('.list-tile', 'Сменить пароль', pane());
    await fill('Текущий пароль', 'old');
    await fill('Новый пароль', '123');
    await click('button', 'Сохранить');
    expect(top().text()).toContain('не короче 8 символов');
    server.changePassword!.mockRejectedValueOnce(new Error('Неверный текущий пароль'));
    await fill('Новый пароль', '12345678');
    await click('button', 'Сохранить');
    expect(top().text()).toContain('Неверный текущий пароль');
    await click('button', 'Сохранить');
    expect(layerCount()).toBe(0);
    expect(text()).toContain('Пароль изменён');
  });

  it('выход из аккаунта возвращает на вход', async () => {
    const { router } = await mountApp('/settings');
    await click('.list-tile', 'Выйти из аккаунта', pane());
    await click('.btn.danger', 'Выйти');
    expect(text()).toContain('Войди в свой аккаунт');
    expect(router.currentRoute.value.path).toBe('/');
  });
});

describe('категории', () => {
  it('создание с выбором типа, значка и цвета', async () => {
    await mountApp('/categories');
    await click('.fab', '', subpage());
    await click('button', 'Создать');
    await fill('Название', 'Спорт');
    await click('.pill button', 'Доход');
    await click('button', 'Спорт');
    await click('button', '#00B894');
    await top().find('input[type=color]').setValue('#123456');
    await click('button', 'Создать');
    expect(server.createCategory).toHaveBeenCalledWith({ name: 'Спорт', icon: 'sports', color: '#123456', type: 'income' });
    expect(layerCount()).toBe(0);
  });

  it('правка и удаление пустой категории', async () => {
    await mountApp('/categories');
    await click('.list-tile', 'Транспорт', subpage());
    await fill('Название', 'Такси');
    await click('button', 'Сохранить');
    expect(server.updateCategory).toHaveBeenCalledWith(2, expect.objectContaining({ name: 'Такси' }));
    await click('.list-tile', 'Транспорт', subpage());
    await click('button', 'Удалить категорию');
    await click('.btn.danger', 'Удалить');
    expect(server.deleteCategory).toHaveBeenCalledWith(2, undefined);
    expect(layerCount()).toBe(0);
  });

  it('категория с данными переносится', async () => {
    server.categoryUsage!.mockResolvedValue({ transactions: 2, budgets: 1, recurring_plans: 1 });
    await mountApp('/categories');
    await click('.list-tile', 'Транспорт', subpage());
    await click('button', 'Удалить категорию');
    expect(top().text()).toContain('операций: 2, планов: 1, регулярных платежей: 1');
    await click('button', 'Перенести и удалить');
    await click('.picker-body', 'Перенести в');
    await click('.menu-item', 'Продукты');
    await click('button', 'Перенести и удалить');
    expect(server.deleteCategory).toHaveBeenCalledWith(2, 1);
  });

  it('некуда переносить и сбой сервера', async () => {
    server.categories!.mockResolvedValue([f.category({ is_default: false })]);
    server.categoryUsage!.mockRejectedValueOnce(new Error('сбой')).mockResolvedValue({ transactions: 1, budgets: 0, recurring_plans: 0 });
    await mountApp('/categories');
    await click('.list-tile', 'Продукты', subpage());
    await click('button', 'Удалить категорию');
    expect(text()).toContain('сбой');
    await click('button', 'Удалить категорию');
    expect(text()).toContain('Некуда переносить');
  });
});

describe('история', () => {
  it('поиск, тип, категория и фильтр из ссылки', async () => {
    const { router } = await mountApp('/history');
    const rows = () => subpage().findAll('.list-card').length;
    expect(rows()).toBe(2);
    await subpage().find('.search input').setValue('аванс');
    expect(rows()).toBe(1);
    await click('button', 'Очистить поиск', subpage());
    await click('.pill button', 'Траты', subpage());
    expect(rows()).toBe(1);
    await click('.pill button', 'Все', subpage());
    await click('.filter-chip', 'Зарплата', subpage());
    expect(rows()).toBe(1);
    await click('.filter-chip', 'Все категории', subpage());
    expect(rows()).toBe(2);
    await click('.list-card', 'молоко', subpage());
    expect(layerCount()).toBe(1);
    await router.push('/history?project=4');
    await settle();
    expect(subpage().text()).toContain('Проект: Ремонт');
    expect(subpage().text()).toContain('Ничего не найдено');
  });

  it('произвольный период', async () => {
    await mountApp('/history');
    await click('button', 'Произвольный период', subpage());
    await click('.day', '10');
    await click('button', 'ОК');
    await click('.day', '2');
    server.transactions!.mockResolvedValueOnce([f.tx({ description: 'из периода' })]);
    await click('button', 'ОК');
    expect(server.transactions).toHaveBeenLastCalledWith({ ledger_id: 1, date_from: '2026-12-02', date_to: '2026-12-10' });
    expect(subpage().text()).toContain('из периода');
    server.transactions!.mockRejectedValueOnce(new Error());
    await useSessionStore().refresh();
    await settle();
    await click('button', 'Сбросить диапазон', subpage());
    expect(subpage().text()).toContain('декабрь');
  });

  it('«Назад» по прямой ссылке ведёт в настройки, иначе — обратно', async () => {
    const { router } = await mountApp('/history');
    await click('button', 'Назад', subpage());
    expect(router.currentRoute.value.path).toBe('/settings');
    expect(document.querySelector('.subpage')).toBeNull();
    const back = vi.spyOn(router, 'back');
    vi.spyOn(router.options.history, 'state', 'get').mockReturnValue({ back: '/dashboard' });
    await router.push('/history');
    await settle();
    await click('button', 'Назад', subpage());
    expect(back).toHaveBeenCalled();
  });
});

describe('проекты и разделы', () => {
  it('создать, переименовать, убрать проект', async () => {
    const { router } = await mountApp('/projects');
    await click('.fab', '', subpage());
    await fill('Название', 'Дом');
    await top().find('input').trigger('keydown', { key: 'Enter' });
    await settle();
    expect(server.createProject).toHaveBeenCalledWith(1, 'Дом');
    await click('button', 'Переименовать', subpage());
    await fill('Название', 'Ремонт 2');
    await click('button', 'Сохранить');
    expect(server.updateProject).toHaveBeenCalledWith(4, 'Ремонт 2');
    await click('button', 'Убрать проект', subpage());
    await click('.btn.danger', 'Убрать');
    expect(server.deleteProject).toHaveBeenCalledWith(4);
    await click('.tile-main', 'Ремонт', subpage());
    expect(router.currentRoute.value.fullPath).toBe('/history?project=4');
  });

  it('пустой список проектов', async () => {
    server.projects!.mockResolvedValue([]);
    await mountApp('/projects');
    expect(subpage().text()).toContain('пока нет проектов');
  });

  it('разделы: итог, переименование, память, удаление', async () => {
    const { router } = await mountApp('/ledgers');
    expect(subpage().text()).toContain('за месяц: +55000 ₽');
    await click('button', 'Переименовать', subpage());
    await fill('Название', 'Моё');
    await click('button', 'Сохранить');
    expect(server.updateLedger).toHaveBeenCalledWith(1, 'Моё');
    await click('button', 'Удалить раздел', subpage());
    expect(top().text()).toContain('операций: 2');
    await click('.btn.danger', 'Удалить');
    expect(server.deleteLedger).toHaveBeenCalledWith(2, true);
    server.ledgerContents!.mockRejectedValueOnce(new Error('нет доступа'));
    await click('button', 'Удалить раздел', subpage());
    expect(text()).toContain('нет доступа');
    server.ledgerContents!.mockResolvedValue({ transactions: 0, notes: 0, budgets: 0, recurring_plans: 0, recurring_tasks: 0, projects: 0, chat_messages: 0 });
    await click('button', 'Удалить раздел', subpage());
    expect(top().text()).toContain('Раздел пустой');
    await click('button', 'Отмена');
    await subpage().findAll('[aria-label="Память ассистента"]')[1]!.trigger('click');
    await settle();
    expect(useSessionStore().currentLedgerId).toBe(2);
    expect(router.currentRoute.value.path).toBe('/memory');
  });
});

describe('заметки, доска, повторяющиеся задачи', () => {
  it('фильтры и поиск по заметкам', async () => {
    await mountApp('/notes');
    const rows = () => subpage().findAll('.list-tile').length;
    expect(rows()).toBe(3);
    await click('.chip', 'Выполненные', subpage());
    expect(rows()).toBe(4);
    await click('.chip', 'Задачи', subpage());
    expect(rows()).toBe(2);
    await click('.chip', 'Заметки', subpage());
    expect(rows()).toBe(2);
    await click('.chip', 'Все', subpage());
    await subpage().find('.search input').setValue('zzz');
    expect(subpage().text()).toContain('Ничего не найдено');
    await subpage().find('.search input').setValue('отчёт');
    expect(subpage().text()).toContain('просрочено');
    await subpage().find('input[type=checkbox]').setValue(true);
    await click('.tile-main', 'Сдать отчёт', subpage());
    expect(layerCount()).toBe(1);
    await click('button', 'Отмена').catch(() => {});
    await click('.fab', '', subpage());
    expect(server.updateNote).toHaveBeenCalledWith(21, { status: 'done' });
  });

  it('пустой список', async () => {
    server.notes!.mockRejectedValue(new Error());
    server.ledgers!.mockResolvedValue([f.ledger()]);
    server.notes!.mockResolvedValue([]);
    await mountApp('/notes');
    expect(subpage().text()).toContain('Пока пусто');
  });

  it('доска: колонки, перетаскивание, выполненные', async () => {
    const { router } = await mountApp('/board');
    expect(subpage().findAll('.board-column')).toHaveLength(2);
    const [todo, progress] = subpage().findAll('.board-column');
    const data = { setData: vi.fn() };
    await todo!.find('.task-card').trigger('dragstart', { dataTransfer: data });
    await progress!.trigger('dragover');
    expect(progress!.classes()).toContain('over');
    await progress!.trigger('dragleave');
    await progress!.trigger('drop');
    await settle();
    expect(server.updateNote).toHaveBeenCalledWith(21, { status: 'in_progress' });
    server.updateNote!.mockClear();
    await progress!.trigger('drop');
    expect(server.updateNote).not.toHaveBeenCalled();
    await click('button', 'Показать выполненные', subpage());
    expect(subpage().findAll('.board-column')).toHaveLength(3);
    await click('.task-card', 'Сдать отчёт', subpage());
    expect(layerCount()).toBe(1);
    await router.push('/board?again');
    await settle();
    await click('.fab', '', subpage());
    expect(top().text()).toContain('Что нужно сделать');
    await router.push('/board');
    await settle();
    await click('button', 'Повторяющиеся задачи', subpage());
    expect(router.currentRoute.value.path).toBe('/recurring');
  });

  it('повторяющиеся задачи: создать, изменить, удалить', async () => {
    server.recurringTasks!.mockResolvedValue([f.rule(), f.rule({ id: 9, priority: null, text: 'Без приоритета' })]);
    await mountApp('/recurring');
    await click('.fab', '', subpage());
    await click('button', 'Добавить');
    await fill('Что нужно делать', 'Зарядка');
    await click('.chip', 'Раз в неделю');
    await click('.chip', 'Пт');
    await click('.chip', 'Высокий');
    await click('button', 'Добавить');
    expect(server.createRecurringTask).toHaveBeenCalledWith(expect.objectContaining({ text: 'Зарядка', recur_type: 'weekly', recur_day: 5, priority: 'high' }));
    await click('.tile-main', 'Полить цветы', subpage());
    await click('.chip', 'Раз в месяц');
    await fill('Число месяца (1-31)', '99');
    await click('.chip', 'Без приоритета');
    await click('button', 'Сохранить');
    expect(server.updateRecurringTask).toHaveBeenCalledWith(8, expect.objectContaining({ recur_day: 31, priority: null }));
    await click('button', 'Удалить', subpage());
    await click('.btn.danger', 'Удалить');
    expect(server.deleteRecurringTask).toHaveBeenCalledWith(8);
  });

  it('нет повторяющихся задач', async () => {
    server.recurringTasks!.mockResolvedValue([]);
    await mountApp('/recurring');
    expect(subpage().text()).toContain('Пока нет повторяющихся задач');
  });
});

describe('память, экспорт, банк', () => {
  it('память правится, очищается; переписка очищается', async () => {
    await mountApp('/memory');
    const area = () => subpage().find<HTMLTextAreaElement>('textarea');
    expect(area().element.value).toBe('любит кофе');
    await area().setValue(' новое ');
    await click('button', 'Сохранить', subpage());
    expect(server.updateMemory).toHaveBeenCalledWith(1, 'новое');
    expect(text()).toContain('Память сохранена');
    await click('button', 'Очистить выжимку', subpage());
    await click('.btn.danger', 'Очистить');
    expect(area().element.value).toBe('');
    await click('button', 'Очистить переписку', subpage());
    await click('.btn.danger', 'Очистить');
    expect(server.clearChat).toHaveBeenCalledWith(1);
  });

  it('экспорт месяца и всего раздела, копирование', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await mountApp('/export');
    await click('button', 'Выгрузить CSV', subpage());
    expect(server.exportCsv).toHaveBeenLastCalledWith({ ledger_id: 1, date_from: '2026-12-01', date_to: '2026-12-31' });
    expect(subpage().text()).toContain('Операций: 1');
    await click('button', 'Копировать', subpage());
    expect(text()).toContain('CSV скопирован');
    await click('button', 'Копировать', subpage());
    expect(text()).toContain('не дал скопировать');
    await click('.segmented button', 'Весь раздел', subpage());
    server.exportCsv!.mockRejectedValue(new Error('нет данных'));
    await click('button', 'Выгрузить CSV', subpage());
    expect(server.exportCsv).toHaveBeenLastCalledWith({ ledger_id: 1 });
    expect(subpage().find('.error-text').text()).toBe('нет данных');
  });

  it('банк: пусто, синхронизация, разбор операций', async () => {
    await mountApp('/bank');
    expect(subpage().text()).toContain('Нет операций на разбор');
    await click('button.btn', 'Синхронизировать', subpage());
    expect(text()).toContain('Найдено новых операций: 1');
    expect(subpage().text()).toContain('ООО Ромашка');
    await click('button', 'Синхронизировать', subpage());
    expect(text()).toContain('Новых операций нет');
    await click('.picker-body', 'Категория', subpage());
    await click('.menu-item', 'Транспорт');
    await click('button', 'Добавить', subpage());
    expect(server.confirmBankOperation).toHaveBeenCalledWith(40, { category_id: 2 });
    await click('button', 'Синхронизировать', subpage());
    await click('button', 'Пропустить', subpage());
    expect(server.skipBankOperation).toHaveBeenCalledWith(40);
    server.bankSync!.mockRejectedValue(new Error('банк не отвечает'));
    await click('button', 'Синхронизировать', subpage());
    expect(text()).toContain('банк не отвечает');
  });
});

describe('чат', () => {
  const history = () => [
    f.chatItem({ id: 29, role: 'user', content: 'такси 200', images: ['data:image/jpeg;base64,x', 'data:image/jpeg;base64,y'] }),
    f.chatItem({
      actions: [
        f.action({ detail: 'операция' }),
        f.action({ type: 'add_note', detail: 'заметка', transaction_id: null, note_id: 20 }),
        f.action({ type: 'set_budget', detail: 'план', transaction_id: null, category_id: 1 }),
        f.action({ detail: 'старое', cancelled: true }),
        f.action({ type: 'delete_note', detail: 'удалить заметку', transaction_id: null, pending: true }),
      ],
    }),
  ];

  it('подсказка отправляется, ввод с клавиатуры', async () => {
    await mountApp('/chat');
    await click('.chip', 'Пачка сигарет 270р', pane());
    expect(server.chat).toHaveBeenCalledWith(1, 'Пачка сигарет 270р', [], expect.anything());
    const input = pane().find('textarea');
    await input.setValue('кофе 100');
    await input.trigger('keydown', { key: 'Enter', shiftKey: true });
    await input.trigger('keydown', { key: 'Enter' });
    await settle();
    expect(server.chat).toHaveBeenLastCalledWith(1, 'кофе 100', [], expect.anything());
    await input.setValue('ещё');
    await click('button', 'Отправить', pane());
    expect(server.chat).toHaveBeenCalledTimes(3);
  });

  it('пока ИИ думает, запрос можно отменить', async () => {
    server.chat!.mockImplementation((_l: number, _m: string, _i: string[], signal: AbortSignal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('стоп')))));
    await mountApp('/chat');
    await click('.chip', 'Где у меня дыры', pane());
    expect(pane().text()).toContain('ИИ думает');
    await click('button', 'Отменить', pane());
    expect(pane().text()).not.toContain('ИИ думает');
    expect(pane().text()).toContain('Не отправлено');
  });

  it('действия: открыть, отменить, подтвердить', async () => {
    server.chatHistory!.mockResolvedValue(history());
    await mountApp('/chat');
    await click('.action', 'операция', pane());
    expect(top().text()).toContain('Удалить операцию');
    await body().find('.layer').trigger('click');
    await click('.action', 'заметка', pane());
    expect(top().text()).toContain('Удалить заметку');
    await body().find('.layer').trigger('click');
    await click('.action', 'план', pane());
    expect(top().text()).toContain('Регулярные платежи');
    await body().find('.layer').trigger('click');
    expect(pane().text()).toContain('Отменено: старое');
    await click('.pending-action button', 'Подтвердить', pane());
    expect(server.decideAction).toHaveBeenCalledWith(30, 4, true);
  });

  it('отмена выполненного и отклонение предложенного', async () => {
    server.chatHistory!.mockResolvedValue(history());
    await mountApp('/chat');
    await click('.pending-action button', 'Отклонить', pane());
    expect(server.decideAction).toHaveBeenCalledWith(30, 4, false);
    server.chatHistory!.mockResolvedValue(history());
    await useSessionStore().switchLedger(2);
    await settle();
    await pane().find('.action-cancel').trigger('click');
    await click('.btn.danger', 'Отменить');
    expect(server.deleteTransaction).toHaveBeenCalledWith(10);
  });

  it('пропавшие записи и сбой при открытии', async () => {
    server.chatHistory!.mockResolvedValue([f.chatItem({ actions: [
      f.action({ detail: 'операция', transaction_id: 999 }),
      f.action({ type: 'add_note', detail: 'заметка', transaction_id: null, note_id: 999 }),
      f.action({ type: 'x', detail: 'категория', transaction_id: null, category_id: 999 }),
      f.action({ type: 'x', detail: 'просто', transaction_id: null }),
    ] })]);
    server.transaction!.mockRejectedValue(new Error());
    await mountApp('/chat');
    await click('.action', 'операция', pane());
    expect(text()).toContain('Операция не найдена');
    await click('.action', 'заметка', pane());
    expect(text()).toContain('Заметка не найдена');
    await click('.action', 'категория', pane());
    expect(text()).toContain('Категория не найдена');
    server.notes!.mockRejectedValue(new Error('нет сети'));
    await click('.action', 'заметка', pane());
    expect(text()).toContain('нет сети');
    await click('.action', 'просто', pane());
    expect(layerCount()).toBe(0);
  });

  it('копирование, повтор, изменение и просмотр фото', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    server.chatHistory!.mockResolvedValue(history());
    await mountApp('/chat');
    await click('button', 'Копировать', pane());
    expect(text()).toContain('Скопировано');
    await click('button', 'Копировать', pane());
    expect(text()).toContain('Не удалось скопировать');
    await pane().find('.bubble-images button').trigger('click');
    await settle();
    await click('button', 'Вперёд');
    expect(top().text()).toContain('2 / 2');
    await click('button', 'Назад');
    await click('button', 'Закрыть');
    await click('button', 'Повторить', pane());
    expect(server.chat).toHaveBeenCalled();
    await click('button', 'Изменить', pane());
    expect(pane().find<HTMLTextAreaElement>('textarea').element.value).toBe('такси 200');
    expect(pane().findAll('.thumb')).toHaveLength(2);
    await pane().find('.thumb button').trigger('click');
    await settle();
    await click('button', 'Закрыть');
    await click('button', 'Убрать фото', pane());
    expect(pane().findAll('.thumb')).toHaveLength(1);
  });

  it('фото чека из камеры или галереи', async () => {
    const inputs: HTMLInputElement[] = [];
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      inputs.push(this);
    });
    await mountApp('/chat');
    await click('button', 'Сфотографировать чек', pane());
    await click('.menu-item', 'Камера');
    expect(inputs[0]!.capture).toBe('environment');
    const pick = async (file: File | undefined) => {
      Object.defineProperty(inputs[0]!, 'files', { value: file ? [file] : [], configurable: true });
      await inputs[0]!.onchange!(new Event('change'));
      await flushPromises();
    };
    await pick(undefined);
    await pick(new File(['x'], 'a.txt', { type: 'text/plain' }));
    expect(text()).toContain('только фото');
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 10, height: 10, close: vi.fn() })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,z');
    await pick(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(pane().findAll('.thumb')).toHaveLength(1);
    await click('button', 'Сфотографировать чек', pane());
    await click('.menu-item', 'Галерея');
    expect(inputs[1]!.capture).toBeFalsy();
  });

  it('подгрузка старой переписки кнопкой и прокруткой', async () => {
    server.chatHistory!.mockResolvedValue(Array.from({ length: 50 }, (_, i) => f.chatItem({ id: 100 + i })));
    await mountApp('/chat');
    server.chatHistory!.mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => f.chatItem({ id: 50 + i })));
    await click('button', 'Загрузить более раннюю переписку', pane());
    server.chatHistory!.mockResolvedValueOnce([f.chatItem({ id: 1 })]);
    await pane().find('#chat-list').trigger('scroll');
    await settle();
    expect(pane().findAll('.bubble')).toHaveLength(101);
    expect(pane().text()).not.toContain('Загрузить более раннюю');
  });
});

// budgets_screen.dart.
import { h, type Child } from '../dom';
import { whole } from '../format';
import { render } from '../render';
import {
  deleteBudget, deleteRecurringPlan, refresh, state, updateRecurringPlan, upsertBudget, upsertRecurringPlan,
} from '../state';
import type { Budget, Category, RecurringPlan } from '../types';
import { badge, categoryGlyph } from '../ui/categories';
import { appBar, field, iconButton, ledgerSwitcher, page, periodSwitcher, sectionTitle } from '../ui/common';
import { icon } from '../ui/icons';
import { confirmDialog, dialog, sheet } from '../ui/overlay';

let showAll = false;

function recurringDialog(category: Category, existing?: RecurringPlan): void {
  const form = {
    description: existing?.description ?? '',
    amount: existing ? whole(existing.amount) : '',
    day: String(existing?.day_of_month ?? 1),
  };
  dialog((close) => {
    const submit = async () => {
      const amount = Number(form.amount.replace(',', '.'));
      const day = Number(form.day);
      if (!(amount > 0) || !Number.isInteger(day) || day < 1 || day > 31) return;
      const description = form.description.trim() || undefined;
      const ok = existing
        ? await updateRecurringPlan(existing.id, { amount, day_of_month: day, description })
        : await upsertRecurringPlan({ category_id: category.id, amount, day_of_month: day, description });
      if (ok) close();
    };
    return [
      h('h2', { class: 'dialog-title' }, existing ? 'Регулярный платёж' : 'Новый регулярный платёж'),
      field({ label: 'Название (например Netflix)', value: form.description, autofocus: true, onInput: (v) => (form.description = v) }),
      field({ label: 'Сумма', value: form.amount, suffix: '₽', inputmode: 'decimal', onInput: (v) => (form.amount = v) }),
      field({ label: 'Число месяца (1-31)', value: form.day, inputmode: 'numeric', onInput: (v) => (form.day = v) }),
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn text', onclick: close }, 'Отмена'),
        h('button', { class: 'btn filled', onclick: () => void submit() }, existing ? 'Сохранить' : 'Добавить')),
    ];
  });
}

/** Единственное место, где правятся регулярные платежи категории; открывается и из чата. */
export function categoryDetailSheet(category: Category): void {
  const remove = async (p: RecurringPlan) => {
    const yes = await confirmDialog({
      title: 'Удалить регулярный платёж?',
      text: `«${p.description ?? category.name}» — ${whole(p.amount)} ₽ каждое ${p.day_of_month} число.`,
      ok: 'Удалить',
    });
    if (yes) await deleteRecurringPlan(p.id);
  };
  sheet(() => {
    const plans = state.recurringPlans.filter((p) => p.category_id === category.id);
    return [
      h('div', { class: 'row gap' }, badge(category.icon, category.color, 32), h('span', { class: 'sheet-title' }, category.name)),
      h('b', null, 'Регулярные платежи'),
      plans.length === 0 ? h('p', { class: 'muted' }, 'Пока нет регулярных платежей в этой категории') : null,
      plans.map((p) =>
        h('div', { class: 'card list-card dense tappable', key: `p${p.id}`, role: 'button', tabindex: 0, onclick: () => recurringDialog(category, p) },
          h('div', { class: 'grow' }, h('div', null, p.description ?? category.name), h('div', { class: 'sub' }, `Каждое ${p.day_of_month} число`)),
          h('span', null, `${whole(p.amount)}₽`),
          iconButton('delete_outline', 'Удалить платёж', (e) => { e.stopPropagation(); void remove(p); }))),
      h('button', { class: 'btn outlined wide', onclick: () => recurringDialog(category) }, icon('add', { size: 18 }), 'Новый регулярный платёж'),
    ];
  });
}

function budgetRow(category: Category, budget: Budget | undefined, plans: RecurringPlan[]): HTMLElement {
  const stored = budget && budget.planned_amount > 0 ? whole(budget.planned_amount) : '';
  const total = plans.reduce((s, p) => s + p.amount, 0);
  const subtitle = plans.length
    ? `${plans.length === 1 ? (plans[0] as RecurringPlan).description : `${plans.length} регулярных`} · ${whole(total)}₽`
    : null;
  const save = (input: HTMLInputElement) => {
    const value = input.value.trim();
    if (value === stored) return;
    // Пустое поле означает «убрать план».
    if (!value) {
      if (budget) void deleteBudget(budget.id);
      return;
    }
    const amount = Number(value.replace(',', '.'));
    if (Number.isFinite(amount) && amount >= 0) void upsertBudget(category.id, amount);
  };
  return h('div', { class: 'card budget-row', key: `b${category.id}-${state.period}-${state.currentLedgerId}` },
    h('button', { class: 'plain budget-name', onclick: () => categoryDetailSheet(category) },
      icon(categoryGlyph(category.icon), { size: 18, color: category.color }),
      h('span', { class: 'grow' }, h('span', null, category.name), subtitle ? h('small', null, subtitle) : null),
      plans.length ? icon('chevron_right_rounded', { size: 18, class: 'muted' }) : null),
    h('label', { class: 'budget-input' },
      h('input', {
        value: stored, placeholder: '0', inputmode: 'decimal', 'aria-label': `План: ${category.name}`,
        onblur: (e: Event) => save(e.target as HTMLInputElement),
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        },
      }),
      h('span', null, '₽')),
  );
}

export function budgetsScreen(): Child {
  const used = new Set([
    ...state.budgets.map((b) => b.category_id),
    ...state.recurringPlans.map((p) => p.category_id),
    ...state.transactions.map((t) => t.category_id),
  ]);
  const visible = showAll ? state.categories : state.categories.filter((c) => used.has(c.id));
  const hidden = state.categories.length - visible.length;
  const rows = (type: string) =>
    visible
      .filter((c) => c.type === type)
      .map((c) => budgetRow(c, state.budgets.find((b) => b.category_id === c.id), state.recurringPlans.filter((p) => p.category_id === c.id)));

  const body = h('div', { class: 'budgets' },
    h('p', { class: 'muted' }, `План на ${state.period}`),
    sectionTitle('Ожидаемые доходы'),
    h('div', { class: 'rows' }, rows('income')),
    sectionTitle('Ожидаемые траты'),
    h('div', { class: 'rows' }, rows('expense')),
    hidden > 0 || showAll
      ? h('button', { class: 'btn text wide', onclick: () => { showAll = !showAll; render(); } },
          showAll ? 'Показать только используемые в разделе' : `Показать все категории (${hidden} скрыто)`)
      : null,
    h('button', { class: 'btn outlined wide', onclick: () => { location.hash = '#/categories'; } },
      icon('tune', { size: 18 }), 'Настроить категории'),
  );
  return page(appBar('Бюджет', ledgerSwitcher(), periodSwitcher()), body);
}

/** При первом открытии вкладки данные перечитываются, как в приложении. */
export const onBudgetsOpen = () => void refresh();

// categories_screen.dart.
import { api } from '../api';
import { h, type Child } from '../dom';
import { render } from '../render';
import { createCategory, deleteCategory, messageOf, state, updateCategory } from '../state';
import type { Category, CategoryUsage, TxType } from '../types';
import { CATEGORY_ICONS, badge } from '../ui/categories';
import { addButton, backBar, field, page, selectField, spinner, typeToggle } from '../ui/common';
import { icon } from '../ui/icons';
import { confirmDialog, dialog, sheet, snackbar, type Close } from '../ui/overlay';

const COLORS = [
  '#6C5CE7', '#00B894', '#E17055', '#0984E3', '#D63031', '#FD79A8',
  '#FDCB6E', '#A29BFE', '#00CEC9', '#636E72', '#B2BEC3', '#E84393',
];

function moveDialog(category: Category, usage: CategoryUsage, candidates: Category[], done: (moveTo: number) => void): void {
  let target: number | null = null;
  const parts = [
    usage.transactions ? `операций: ${usage.transactions}` : '',
    usage.budgets ? `планов: ${usage.budgets}` : '',
    usage.recurring_plans ? `регулярных платежей: ${usage.recurring_plans}` : '',
  ].filter(Boolean).join(', ');
  dialog((close) => [
    h('h2', { class: 'dialog-title' }, `Удалить «${category.name}»?`),
    h('p', { class: 'dialog-text' },
      `В категории есть данные (${parts}). Их нужно перенести в другую категорию — иначе деньги пропадут из отчётов.`),
    selectField<number | null>('Перенести в',
      candidates.map((c) => ({ value: c.id as number | null, content: () => c.name })),
      target,
      (v) => { target = v; render(); }),
    h('div', { class: 'dialog-actions' },
      h('button', { class: 'btn text', onclick: close }, 'Отмена'),
      h('button', {
        class: 'btn filled danger', disabled: target === null,
        onclick: () => { close(); done(target as number); },
      }, 'Перенести и удалить')),
  ]);
}

async function remove(category: Category, closeSheet: Close): Promise<void> {
  let usage: CategoryUsage;
  try {
    usage = await api.categoryUsage(category.id);
  } catch (e) {
    snackbar(messageOf(e), true);
    return;
  }
  const finish = async (moveTo?: number) => {
    if (await deleteCategory(category.id, moveTo)) closeSheet();
  };
  if (usage.transactions + usage.budgets + usage.recurring_plans > 0) {
    const candidates = state.categories.filter((c) => c.type === category.type && c.id !== category.id);
    if (!candidates.length) {
      snackbar('Некуда переносить: нет другой категории того же типа', true);
      return;
    }
    moveDialog(category, usage, candidates, (id) => void finish(id));
    return;
  }
  const yes = await confirmDialog({
    title: `Удалить «${category.name}»?`,
    text: 'В категории нет операций, планов и регулярных платежей.',
    ok: 'Удалить',
  });
  if (yes) await finish();
}

function editor(category?: Category): void {
  const form = {
    name: category?.name ?? '',
    icon: category?.icon ?? 'receipt',
    color: category?.color ?? '#6C5CE7',
    type: (category?.type ?? 'expense') as TxType,
    saving: false,
  };
  const set = (patch: Partial<typeof form>) => {
    Object.assign(form, patch);
    render();
  };
  sheet((close) => {
    const save = async () => {
      const name = form.name.trim();
      if (!name) return;
      set({ saving: true });
      const data = { name, icon: form.icon, color: form.color };
      const ok = category ? await updateCategory(category.id, data) : await createCategory({ ...data, type: form.type });
      set({ saving: false });
      if (ok) close();
    };
    const swatch = (hex: string) =>
      h('button', {
        type: 'button', class: `swatch${form.color === hex ? ' on' : ''}`, style: `background:${hex}`,
        'aria-label': hex, onclick: () => set({ color: hex }),
      }, form.color === hex ? icon('check', { size: 18 }) : null);
    return [
      h('h2', { class: 'dialog-title' }, category ? 'Категория' : 'Новая категория'),
      field({ label: 'Название', value: form.name, autofocus: !category, onInput: (v) => (form.name = v) }),
      category ? null : typeToggle(form.type, (v) => set({ type: v })),
      h('b', null, 'Иконка'),
      h('div', { class: 'icon-grid' },
        Object.entries(CATEGORY_ICONS).map(([key, [glyph, label]]) =>
          h('button', {
            type: 'button', class: 'icon-choice', title: label, 'aria-label': label, 'aria-pressed': String(form.icon === key),
            style: form.icon === key
              ? `border:2px solid ${form.color};color:${form.color};background:color-mix(in srgb, ${form.color} 15%, transparent)`
              : '',
            onclick: () => set({ icon: key }),
          }, icon(glyph, { size: 20 })))),
      h('b', null, 'Цвет'),
      h('div', { class: 'swatches' },
        COLORS.map(swatch),
        COLORS.includes(form.color) ? null : swatch(form.color),
        h('label', { class: 'swatch custom', title: 'Свой цвет' },
          icon('add', { size: 18 }),
          h('input', {
            type: 'color', value: form.color, 'aria-label': 'Свой цвет',
            onchange: (e: Event) => set({ color: (e.target as HTMLInputElement).value.toUpperCase() }),
          }))),
      h('button', { class: 'btn filled wide', disabled: form.saving, onclick: () => void save() },
        form.saving ? spinner(20) : category ? 'Сохранить' : 'Создать'),
      category && !category.is_default
        ? h('button', { class: 'btn outlined wide danger-text', disabled: form.saving, onclick: () => void remove(category, close) },
            icon('delete_outline', { size: 18 }), 'Удалить категорию')
        : null,
    ];
  });
}

const tile = (c: Category) =>
  h('button', { class: 'list-tile', key: `c${c.id}`, onclick: () => editor(c) },
    badge(c.icon, c.color),
    h('span', { class: 'grow' }, h('span', { class: 'body-large' }, c.name), c.is_default ? h('span', { class: 'sub' }, 'Стандартная') : null),
    icon('chevron_right'));

export function categoriesScreen(): Child {
  const group = (title: string, type: TxType) => [
    h('b', { class: 'group-head' }, title),
    state.categories.filter((c) => c.type === type).map(tile),
  ];
  return [
    page(backBar('Категории'),
      h('div', { class: 'with-fab' },
        h('p', { class: 'hint' }, 'Категории общие для всех разделов. Стандартные удалить нельзя — их можно переименовать.'),
        group('Траты', 'expense'),
        group('Доходы', 'income'))),
    addButton(() => editor(), 'Новая категория'),
  ];
}

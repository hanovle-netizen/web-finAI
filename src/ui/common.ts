// Общие элементы экранов — перенос widgets/common.dart и ledger_switcher.dart.
import { h, type Child, type Props } from '../dom';
import { monthTitle, shiftPeriod } from '../format';
import { render } from '../render';
import { createLedger, currentLedger, setPeriod, state, switchLedger } from '../state';
import { icon } from './icons';
import { dialog, menu, type Close } from './overlay';
import { pickMonth } from './pickers';

export const ledgerIcon = (kind: string): string => (kind === 'business' ? 'business_center_outlined' : 'home_outlined');

export const spinner = (size = 36): HTMLElement =>
  h('span', { class: 'spinner', style: `width:${size}px;height:${size}px`, role: 'progressbar', 'aria-label': 'Загрузка' });

export const iconButton = (name: string, label: string, onclick: ((e: Event) => void) | null, props: Props = {}): HTMLElement =>
  h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick, disabled: !onclick, ...props }, icon(name));

export function appBar(title: Child, ...actions: Child[]): HTMLElement {
  return h('header', { class: 'app-bar' }, h('div', { class: 'app-bar-title' }, h('span', null, title)), actions);
}

/** Прокручиваемое тело экрана; шапка слегка окрашивается, когда под неё уехало содержимое. */
export function page(bar: Child, body: Child, props: Props = {}): Child {
  return [
    bar,
    h('main', {
      class: 'scroll',
      ...props,
      onscroll: (e: Event) => {
        const el = e.currentTarget as HTMLElement;
        el.previousElementSibling?.classList.toggle('scrolled', el.scrollTop > 0);
      },
    }, body),
  ];
}

export const sectionTitle = (title: string, trailing?: Child): HTMLElement =>
  h('div', { class: 'section-title' }, h('h3', null, title), trailing);

export function statCard(label: string, value: string, color: string, glyph: string): HTMLElement {
  return h('div', { class: 'card stat' },
    h('span', { class: 'stat-icon', style: `background:color-mix(in srgb, ${color} 15%, transparent)` }, icon(glyph, { color, size: 20 })),
    h('span', { class: 'stat-label' }, label),
    h('span', { class: 'stat-value' }, value),
  );
}

export const addButton = (onclick: () => void, label = 'Добавить операцию'): HTMLElement =>
  h('button', { class: 'fab', 'aria-label': label, onclick }, icon('add'));

export interface PillOption<T> { value: T; label: string; color: string }

/** Скользящий переключатель из двух вариантов. */
export function pill<T>(options: [PillOption<T>, PillOption<T>], value: T, onChange: ((v: T) => void) | null): HTMLElement {
  const index = options[0].value === value ? 0 : 1;
  return h('div', { class: `pill${onChange ? '' : ' disabled'}` },
    h('div', { class: 'pill-thumb', style: `left:${index ? 'calc(50% + 0px)' : '4px'};background:${(options[index] as PillOption<T>).color}` }),
    options.map((o, i) =>
      h('button', { type: 'button', class: i === index ? 'active' : '', onclick: () => onChange?.(o.value), disabled: !onChange }, o.label),
    ),
  );
}

export const typeToggle = (value: 'expense' | 'income', onChange: ((v: 'expense' | 'income') => void) | null): HTMLElement =>
  pill(
    [{ value: 'expense', label: 'Трата', color: 'var(--expense)' }, { value: 'income', label: 'Доход', color: 'var(--income)' }],
    value,
    onChange,
  );

/** Сегментированная кнопка Material. */
export function segmented<T>(items: { value: T; label: string; icon?: string }[], value: T, onChange: (v: T) => void, check = true): HTMLElement {
  return h('div', { class: 'segmented' },
    items.map((s) => {
      const on = s.value === value;
      const glyph = on && check ? 'check' : s.icon;
      return h('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), onclick: () => onChange(s.value) },
        glyph ? icon(glyph, { size: 18 }) : null, h('span', null, s.label));
    }),
  );
}

export interface FieldProps extends Props {
  label: string;
  value: string;
  onInput: (value: string) => void;
  suffix?: string;
  prefixIcon?: string;
  multiline?: boolean;
}

/** Поле с «плавающей» подписью. */
export function field({ label, value, onInput, suffix, prefixIcon, multiline, ...rest }: FieldProps): HTMLElement {
  const input = h(multiline ? 'textarea' : 'input', {
    ...rest,
    value,
    placeholder: ' ',
    rows: multiline ? 2 : undefined,
    oninput: (e: Event) => onInput((e.target as HTMLInputElement).value),
  });
  return h('label', { class: `field${prefixIcon ? ' with-icon' : ''}` },
    prefixIcon ? icon(prefixIcon, { class: 'prefix' }) : null,
    input,
    h('span', { class: 'field-label' }, label),
    suffix ? h('span', { class: 'field-suffix' }, suffix) : null,
  );
}

/** Поле, значение которого выбирается нажатием (дата, категория). */
export function pickerField(label: string, value: Child, onclick: ((e: Event) => void) | null, trailing?: Child): HTMLElement {
  return h('div', { class: `field picker${onclick ? '' : ' disabled'}` },
    h('button', { type: 'button', class: 'picker-body', onclick, disabled: !onclick },
      h('span', { class: 'field-label' }, label),
      h('span', { class: 'picker-value' }, value),
    ),
    trailing,
  );
}

export interface Choice<T> { value: T; content: () => Child }

export function selectField<T>(label: string, choices: Choice<T>[], value: T, onChange: (v: T) => void): HTMLElement {
  const selected = choices.find((c) => c.value === value);
  const open = (e: Event) => {
    const anchor = (e.currentTarget as HTMLElement).closest('.field') as HTMLElement;
    menu(anchor, (close) =>
      choices.map((c) =>
        h('button', { class: `menu-item${c.value === value ? ' selected' : ''}`, onclick: () => { close(); onChange(c.value); } },
          h('span', { class: 'row' }, c.content())),
      ),
    );
  };
  return pickerField(label, h('span', { class: 'row' }, selected?.content()), open, icon('arrow_drop_down'));
}

export function chip(label: string, selected: boolean, onclick: () => void, dot?: string): HTMLElement {
  return h('button', { type: 'button', class: `chip${selected ? ' selected' : ''}`, onclick },
    selected && !dot ? icon('check', { size: 18 }) : null,
    dot ? h('i', { class: 'chip-dot', style: `background:${dot}` }) : null,
    label,
  );
}

export function periodSwitcher(): HTMLElement {
  const period = state.period;
  return h('div', { class: 'period' },
    iconButton('chevron_left', 'Предыдущий месяц', () => void setPeriod(shiftPeriod(period, -1))),
    h('button', { class: 'period-label', onclick: () => pickMonth(period, (p) => void setPeriod(p)) }, monthTitle(period)),
    iconButton('chevron_right', 'Следующий месяц', () => void setPeriod(shiftPeriod(period, 1))),
  );
}

function newLedgerDialog(): void {
  let name = '';
  let kind = 'business';
  dialog((close) => [
    h('h2', { class: 'dialog-title' }, 'Новый раздел'),
    field({ label: 'Название', value: name, onInput: (v) => (name = v), autofocus: true, title: 'Например «ИП»' }),
    segmented(
      [{ value: 'personal', label: 'Личное' }, { value: 'business', label: 'Бизнес' }],
      kind,
      (v) => { kind = v; render(); },
    ),
    h('div', { class: 'dialog-actions' },
      h('button', { class: 'btn text', onclick: close }, 'Отмена'),
      h('button', {
        class: 'btn filled',
        onclick: () => {
          if (!name.trim()) return;
          close();
          void createLedger(name.trim(), kind);
        },
      }, 'Создать'),
    ),
  ]);
}

export function ledgerSwitcher(): Child {
  const current = currentLedger();
  if (!current) return null;
  const open = (e: Event) =>
    menu(e.currentTarget as HTMLElement, (close) => [
      state.ledgers.map((l) =>
        h('button', { class: 'menu-item', onclick: () => { close(); void switchLedger(l.id); } },
          icon(ledgerIcon(l.kind), { size: 18 }), h('span', { class: 'grow' }, l.name),
          l.id === current.id ? icon('check', { size: 18 }) : null),
      ),
      h('hr'),
      h('button', { class: 'menu-item', onclick: () => { close(); newLedgerDialog(); } }, icon('add', { size: 18 }), 'Новый раздел'),
    ]);
  return h('button', { class: 'ledger-switcher', title: 'Сменить раздел', onclick: open },
    icon(ledgerIcon(current.kind), { size: 18 }),
    h('span', null, current.name),
    icon('expand_more_rounded', { size: 18 }),
  );
}

// ——— экраны поверх вкладок ———

/** Сколько переходов было за сессию: по прямой ссылке «Назад» ведёт на вкладку, а не с сайта. */
export const navigation = { moves: 0 };

export function goBack(): void {
  if (navigation.moves > 0) history.back();
  else location.hash = '#/settings';
}

export const backBar = (title: Child, ...actions: Child[]): HTMLElement =>
  h('header', { class: 'app-bar' },
    iconButton('arrow_back', 'Назад', goBack),
    h('div', { class: 'app-bar-title' }, h('span', null, title)),
    actions);

export function searchBox(value: string, hint: string, onInput: (v: string) => void): HTMLElement {
  return h('div', { class: 'search' },
    icon('search', { size: 20 }),
    h('input', { value, placeholder: hint, 'aria-label': hint, oninput: (e: Event) => onInput((e.target as HTMLInputElement).value) }),
    value ? iconButton('close', 'Очистить поиск', () => onInput('')) : null,
  );
}

export const emptyState = (...children: Child[]): HTMLElement => h('div', { class: 'center empty muted' }, ...children);

/** Диалог с одним полем; закрывается, только если сохранить удалось. */
export function nameDialog(title: string, initial: string, ok: string, save: (name: string) => Promise<boolean>, hint?: string): void {
  let name = initial;
  dialog((close: Close) => {
    const submit = async () => {
      if (name.trim() && (await save(name.trim()))) close();
    };
    return [
      h('h2', { class: 'dialog-title' }, title),
      field({
        label: 'Название', value: name, autofocus: true, title: hint,
        onInput: (v) => (name = v),
        onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void submit(); },
      }),
      hint ? h('p', { class: 'footnote' }, hint) : null,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn text', onclick: close }, 'Отмена'),
        h('button', { class: 'btn filled', onclick: () => void submit() }, ok)),
    ];
  });
}

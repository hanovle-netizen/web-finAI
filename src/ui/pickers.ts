// Выбор даты, времени, месяца и сетка календаря.
import { h, type Child } from '../dom';
import { daysInMonth, monthTitle, pad, periodOf, sameDay, shiftPeriod, fromIso } from '../format';
import { render } from '../render';
import { icon } from './icons';
import { dialog, sheet } from './overlay';

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

export interface GridOptions {
  period: string;
  selected: Date;
  onSelect: (day: Date) => void;
  onPeriod: (period: string) => void;
  /** Сколько точек-событий под днём. */
  events?: (day: Date) => number;
}

/** Месячная сетка, как TableCalendar: неделя с воскресенья. */
export function monthGrid(o: GridOptions): HTMLElement {
  const first = fromIso(`${o.period}-01`);
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const weeks = Math.ceil((first.getDay() + daysInMonth(first)) / 7);
  const today = new Date();
  const cells: Child[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const outside = periodOf(day) !== o.period;
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const count = Math.min(4, o.events?.(day) ?? 0);
    const cls = ['day', outside && 'outside', weekend && 'weekend', sameDay(day, today) && 'today', sameDay(day, o.selected) && 'selected']
      .filter(Boolean)
      .join(' ');
    cells.push(
      h('button', { class: cls, onclick: () => o.onSelect(day) },
        h('span', null, day.getDate()),
        count ? h('i', { class: 'dots' }, Array.from({ length: count }, () => h('b'))) : null,
      ),
    );
  }

  let startX: number | null = null;
  return h('div', {
    class: 'month',
    ontouchstart: (e: TouchEvent) => (startX = e.touches[0]?.clientX ?? null),
    ontouchend: (e: TouchEvent) => {
      const dx = (e.changedTouches[0]?.clientX ?? 0) - (startX ?? 0);
      if (startX !== null && Math.abs(dx) > 60) o.onPeriod(shiftPeriod(o.period, dx < 0 ? 1 : -1));
      startX = null;
    },
  },
    h('div', { class: 'month-head' },
      h('button', { class: 'icon-btn', 'aria-label': 'Предыдущий месяц', onclick: () => o.onPeriod(shiftPeriod(o.period, -1)) }, icon('chevron_left')),
      h('span', null, monthTitle(o.period)),
      h('button', { class: 'icon-btn', 'aria-label': 'Следующий месяц', onclick: () => o.onPeriod(shiftPeriod(o.period, 1)) }, icon('chevron_right')),
    ),
    h('div', { class: 'weekdays' }, WEEKDAYS.map((w, i) => h('span', { class: i === 0 || i === 6 ? 'weekend' : '' }, w))),
    h('div', { class: 'days' }, cells),
  );
}

export function pickDate(initial: Date, done: (day: Date) => void): void {
  let selected = initial;
  let period = periodOf(initial);
  dialog((close) => [
    h('p', { class: 'dialog-label' }, 'Выберите дату'),
    monthGrid({
      period,
      selected,
      onSelect: (day) => {
        selected = day;
        period = periodOf(day);
        render();
      },
      onPeriod: (p) => {
        period = p;
        render();
      },
    }),
    h('div', { class: 'dialog-actions' },
      h('button', { class: 'btn text', onclick: close }, 'Отмена'),
      h('button', { class: 'btn text', onclick: () => { close(); done(selected); } }, 'ОК'),
    ),
  ]);
}

export function pickTime(initial: string | null, done: (time: string) => void): void {
  const now = new Date();
  let [hour, minute] = (initial ?? `${pad(now.getHours())}:${pad(now.getMinutes())}`).split(':').map(Number) as [number, number];
  const part = (value: number, max: number, set: (n: number) => void, label: string) =>
    h('input', {
      class: 'time-part', type: 'number', min: '0', max: String(max), value: pad(value), 'aria-label': label,
      oninput: (e: Event) => set(Math.min(max, Math.max(0, Number((e.target as HTMLInputElement).value) || 0))),
    });
  dialog((close) => [
    h('p', { class: 'dialog-label' }, 'Укажите время'),
    h('div', { class: 'time-row' },
      part(hour, 23, (n) => (hour = n), 'Часы'),
      h('span', null, ':'),
      part(minute, 59, (n) => (minute = n), 'Минуты'),
    ),
    h('div', { class: 'dialog-actions' },
      h('button', { class: 'btn text', onclick: close }, 'Отмена'),
      h('button', { class: 'btn text', onclick: () => { close(); done(`${pad(hour)}:${pad(minute)}`); } }, 'ОК'),
    ),
  ]);
}

const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];

export function pickMonth(period: string, done: (period: string) => void): void {
  const [initialYear = 0, initialMonth = 1] = period.split('-').map(Number);
  let year = initialYear;
  const now = periodOf(new Date());
  const shift = (delta: number) => () => {
    year += delta;
    render();
  };
  sheet((close) => [
    h('div', { class: 'year-row' },
      h('button', { class: 'icon-btn', 'aria-label': 'Предыдущий год', onclick: shift(-1) }, icon('chevron_left')),
      h('span', { class: 'title-large' }, year),
      h('button', { class: 'icon-btn', 'aria-label': 'Следующий год', onclick: shift(1) }, icon('chevron_right')),
    ),
    h('div', { class: 'month-cells' },
      MONTHS.map((label, i) => {
        const value = `${year}-${pad(i + 1)}`;
        const cls = year === initialYear && i + 1 === initialMonth ? 'selected' : value === now ? 'current' : '';
        return h('button', { class: `month-cell ${cls}`, onclick: () => { close(); done(value); } }, label);
      }),
    ),
  ]);
}

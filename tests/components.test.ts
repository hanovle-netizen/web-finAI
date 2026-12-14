import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import AppIcon from '../src/components/base/AppIcon.vue';
import PillToggle from '../src/components/base/PillToggle.vue';
import TextField from '../src/components/base/TextField.vue';
import BalanceChart from '../src/components/charts/BalanceChart.vue';
import ComparisonChart from '../src/components/charts/ComparisonChart.vue';
import DonutChart from '../src/components/charts/DonutChart.vue';
import MonthGrid from '../src/components/MonthGrid.vue';
import { fromIso } from '../src/format';

describe('значок', () => {
  it.each([
    ['home_outlined', 'material-icons-outlined', 'home'],
    ['send_rounded', 'material-icons-round', 'send'],
    ['add', 'material-icons', 'add'],
  ])('%s берётся из своего шрифта', (name, font, glyph) => {
    const icon = mount(AppIcon, { props: { name, size: 18, color: 'red' } });
    expect(icon.classes()).toContain(font);
    expect(icon.text()).toBe(glyph);
    expect(icon.attributes('style')).toContain('font-size: 18px');
  });
});

describe('поле и переключатель', () => {
  it('поле отдаёт набранное и берёт фокус по просьбе', async () => {
    const field = mount(TextField, { props: { label: 'Имя', modelValue: '', focus: true, suffix: '₽' }, attachTo: document.body });
    expect(document.activeElement).toBe(field.find('input').element);
    await field.find('input').setValue('а');
    expect(field.emitted('update:modelValue')).toEqual([['а']]);
  });

  it('переключатель из трёх вариантов двигает бегунок', async () => {
    const options = [1, 2, 3].map((v) => ({ value: v, label: String(v), color: 'red' }));
    const pill = mount(PillToggle<number>, { props: { options, modelValue: 2 } });
    expect(pill.classes()).toContain('three');
    expect(pill.find('.pill-thumb').attributes('style')).toContain('calc(');
    await pill.findAll('button')[2]!.trigger('click');
    expect(pill.emitted('update:modelValue')).toEqual([[3]]);
  });
});

describe('графики', () => {
  const points = Array.from({ length: 10 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, balance: i * 100 - 300 }));

  it('пустой график говорит об этом', () => {
    expect(mount(BalanceChart, { props: { points: [] } }).text()).toBe('Нет данных');
  });

  it('линия баланса: пять подписей, нулевая черта, подсказка под пальцем', async () => {
    const chart = mount(BalanceChart, { props: { points } });
    expect(chart.findAll('text.axis')).toHaveLength(5);
    expect(chart.find('.zero-line').exists()).toBe(true);
    expect(chart.findAll('.grid-line')).toHaveLength(4);
    await chart.find('svg').trigger('pointermove', { clientX: 10000 });
    expect(chart.find('.tooltip').text()).toContain('10.12');
    await chart.find('svg').trigger('pointerleave');
    expect(chart.find('.tooltip').exists()).toBe(false);
  });

  it('одна точка и ровная линия не ломают масштаб', () => {
    const chart = mount(BalanceChart, { props: { points: [points[0]!] } });
    expect(chart.html()).not.toContain('NaN');
  });

  it('сравнение с прошлыми месяцами: две линии и сегодняшнее число', async () => {
    const chart = mount(ComparisonChart, { props: { current: [1, 2], average: [2, 3, 4], day: 2, days: 3, accent: 'red' } });
    expect(chart.findAll('path')).toHaveLength(2);
    expect(chart.find('.axis.strong').text()).toBe('2');
    await chart.find('svg').trigger('pointerdown', { clientX: 10000 });
    expect(chart.find('.tooltip').text()).toContain('3 числа');
  });

  it('кольцо делится по долям', () => {
    const donut = mount(DonutChart, { props: { slices: [{ value: 3, color: 'a' }, { value: 1, color: 'b' }] } });
    const [first, second] = donut.findAll('circle');
    expect(Number(first!.attributes('stroke-dasharray')!.split(' ')[0])).toBeGreaterThan(Number(second!.attributes('stroke-dasharray')!.split(' ')[0]));
    expect(mount(DonutChart, { props: { slices: [{ value: 0, color: 'a' }] } }).html()).not.toContain('NaN');
  });
});

describe('календарная сетка', () => {
  const touch = (x: number) => ({ clientX: x });

  it('пять недель декабря, точки событий, выбор и свайп', async () => {
    const grid = mount(MonthGrid, {
      props: { period: '2026-12', selected: fromIso('2026-12-10'), events: (d: Date) => (d.getDate() === 14 ? 9 : 0) },
    });
    expect(grid.findAll('.day')).toHaveLength(35);
    expect(grid.findAll('.day.today .dots b')).toHaveLength(4);
    expect(grid.find('.day.selected').text()).toBe('10');
    await grid.find('.day').trigger('click');
    expect((grid.emitted('select')![0]![0] as Date).getDate()).toBe(29);
    await grid.trigger('touchstart', { touches: [touch(200)] });
    await grid.trigger('touchend', { changedTouches: [touch(50)] });
    await grid.trigger('touchstart', { touches: [touch(50)] });
    await grid.trigger('touchend', { changedTouches: [touch(200)] });
    await grid.trigger('touchstart', { touches: [touch(50)] });
    await grid.trigger('touchend', { changedTouches: [touch(60)] });
    expect(grid.emitted('period')).toEqual([['2027-01'], ['2026-11']]);
  });
});

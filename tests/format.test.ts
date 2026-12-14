import { describe, expect, it } from 'vitest';
import {
  dateRu, dayTitle, dayTitleYear, daysInMonth, fromIso, money, monthTitle, pad, periodOf, rangeTitle, sameDay,
  serverUtc, shiftPeriod, shortTime, toIso, whole,
} from '../src/format';

describe('форматирование', () => {
  it('деньги и числа', () => {
    expect(money(1500).replace(/\s/g, ' ')).toBe('1 500 ₽');
    expect(whole(99.6)).toBe('100');
    expect(pad(7)).toBe('07');
  });
  it('даты туда и обратно', () => {
    const d = fromIso('2026-02-09T10:00:00');
    expect(toIso(d)).toBe('2026-02-09');
    expect(dateRu(d)).toBe('09.02.2026');
    expect(periodOf(d)).toBe('2026-02');
    expect(daysInMonth(d)).toBe(28);
    expect(sameDay(d, new Date(2026, 1, 9, 23))).toBe(true);
  });
  it('сдвиг месяца переходит через год', () => {
    expect(shiftPeriod('2026-01', -1)).toBe('2025-12');
    expect(shiftPeriod('2026-12', 1)).toBe('2027-01');
  });
  it('подписи по-русски', () => {
    const d = fromIso('2026-12-14');
    expect(monthTitle('2026-12')).toContain('декабрь');
    expect(dayTitle(d)).toBe('14 декабря');
    expect(dayTitleYear(d)).toBe('14 декабря 2026');
    expect(rangeTitle(fromIso('2026-12-01'), d)).toContain('2026');
  });
  it('время сервера считается UTC', () => {
    expect(serverUtc('2026-12-14T10:00:00').toISOString()).toBe('2026-12-14T10:00:00.000Z');
    expect(serverUtc('2026-12-14T10:00:00+03:00').toISOString()).toBe('2026-12-14T07:00:00.000Z');
    expect(shortTime('09:30:00')).toBe('09:30');
  });
});

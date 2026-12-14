import { flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { byDate, isDone, overdue } from '../src/composables/allNotes';
import { categoryGlyph, ledgerIcon } from '../src/composables/categoryIcons';
import { asDataUrl, imageSrc, prepareImage } from '../src/composables/images';
import { signOf, toneOf } from '../src/composables/labels';
import { planMatches, ruleSubtitle, taskMatches } from '../src/composables/recurrence';
import { fromIso } from '../src/format';
import { compareNotes } from '../src/stores/notes';
import * as f from './fixtures';

describe('значки и знаки', () => {
  it('значок категории: ключ, эмодзи из старых данных, неизвестный', () => {
    expect(categoryGlyph('car')).toBe('directions_car_outlined');
    expect(categoryGlyph('🚗')).toBe('directions_car_outlined');
    expect(categoryGlyph('???')).toBe('category_outlined');
    expect(ledgerIcon('business')).toBe('business_center_outlined');
    expect(ledgerIcon('personal')).toBe('home_outlined');
    expect([toneOf('income'), signOf('income'), toneOf('expense'), signOf('expense')])
      .toEqual(['var(--income)', '+', 'var(--expense)', '-']);
  });
});

describe('повторения', () => {
  it('план попадает на своё число, в коротком месяце — на последнее', () => {
    const p = f.plan({ day_of_month: 31 });
    expect(planMatches(p, fromIso('2026-12-31'))).toBe(true);
    expect(planMatches(p, fromIso('2027-02-28'))).toBe(true);
    expect(planMatches(p, fromIso('2026-12-30'))).toBe(false);
    expect(planMatches(p, fromIso('2026-09-30'))).toBe(false); // раньше создания
  });
  it('правило задачи: каждый день, по неделям, по месяцам', () => {
    const monday = fromIso('2026-12-14');
    expect(taskMatches(f.rule(), monday)).toBe(true);
    expect(taskMatches(f.rule({ recur_type: 'weekly', recur_day: 1 }), monday)).toBe(true);
    expect(taskMatches(f.rule({ recur_type: 'weekly', recur_day: 7 }), fromIso('2026-12-13'))).toBe(true);
    expect(taskMatches(f.rule({ recur_type: 'monthly', recur_day: 14 }), monday)).toBe(true);
    expect(taskMatches(f.rule({ recur_type: 'monthly', recur_day: null }), monday)).toBe(false);
  });
  it('подпись правила', () => {
    expect(ruleSubtitle(f.rule())).toBe('Каждый день');
    expect(ruleSubtitle(f.rule({ recur_type: 'weekly', recur_day: 5, title: 'Дом' }))).toBe('Раз в неделю · Пт · Полить цветы');
    expect(ruleSubtitle(f.rule({ recur_type: 'monthly', recur_day: 3 }))).toBe('Раз в месяц · 3 число');
  });
});

describe('порядок заметок', () => {
  const timed = f.note({ id: 1, time: '09:00:00' });
  const later = f.note({ id: 2, time: '18:00:00' });
  const plain = f.note({ id: 3 });
  const undated = f.note({ id: 4, date: null });
  it('внутри дня сначала записи со временем', () => {
    expect([plain, later, timed].sort(compareNotes).map((n) => n.id)).toEqual([1, 2, 3]);
    expect(compareNotes(plain, f.note({ id: 9 }))).toBeLessThan(0);
  });
  it('без даты всегда в конце', () => {
    const tomorrow = f.note({ id: 5, date: '2026-12-15' });
    expect([undated, plain, tomorrow].sort((a, b) => byDate(a, b, 1)).map((n) => n.id)).toEqual([3, 5, 4]);
    expect([undated, plain, tomorrow].sort((a, b) => byDate(a, b, -1)).map((n) => n.id)).toEqual([5, 3, 4]);
    expect(byDate(undated, f.note({ id: 6, date: null }), 1)).toBeLessThan(0);
  });
  it('просрочка и готовность только у задач', () => {
    expect(overdue(f.note({ is_task: true }))).toBe(true);
    expect(overdue(f.note({ is_task: true, date: '2026-12-15' }))).toBe(false);
    expect(overdue(f.note())).toBe(false);
    expect(isDone(f.note({ is_task: true, status: 'done' }))).toBe(true);
  });
});

describe('фото чеков', () => {
  const file = new File(['x'], 'a.png', { type: 'image/png' });

  it('не фото и битое фото отклоняются', async () => {
    await expect(prepareImage(new File(['x'], 'a.txt', { type: 'text/plain' }))).rejects.toThrow('только фото');
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error(); }));
    await expect(prepareImage(file)).rejects.toThrow('Не удалось прочитать');
  });

  it('большое фото уменьшается до 1600 px', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 3200, height: 1600, close: vi.fn() })));
    const ctx = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,x');
    await expect(prepareImage(file)).resolves.toBe('data:image/jpeg;base64,x');
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 800);
  });

  it('фото из истории загружается с токеном один раз', async () => {
    const load = vi.spyOn(api, 'chatImage').mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    URL.createObjectURL = vi.fn(() => 'blob:1');
    expect(imageSrc('data:x')).toBe('data:x');
    expect(imageSrc('/ai/images/1')).toBe('');
    expect(imageSrc('/ai/images/1')).toBe('');
    await flushPromises();
    expect(imageSrc('/ai/images/1')).toBe('blob:1');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('для повтора фото читается обратно в data-URL', async () => {
    const load = vi.spyOn(api, 'chatImage').mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    await expect(asDataUrl('data:x')).resolves.toBe('data:x');
    await expect(asDataUrl('/ai/images/2')).resolves.toMatch(/^data:image\/jpeg;base64,/);
    load.mockRejectedValue(new Error());
    await expect(asDataUrl('/ai/images/3')).resolves.toBeNull();
  });
});

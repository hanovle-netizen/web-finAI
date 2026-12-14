import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, vi } from 'vitest';

/** «Сегодня» в тестах постоянное: даты в фикстурах не устаревают. */
export const TODAY = new Date(2026, 11, 14, 12, 0, 0);

export const media = { dark: false, listeners: new Set<(e: { matches: boolean }) => void>() };

window.matchMedia = ((query: string) => ({
  get matches() {
    return media.dark;
  },
  media: query,
  addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => media.listeners.add(fn),
  removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) => media.listeners.delete(fn),
})) as unknown as typeof window.matchMedia;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TODAY);
});

afterEach(async () => {
  await flushPromises();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  media.dark = false;
  media.listeners.clear();
  document.body.innerHTML = '';
});

// Всплывающие слои (шторки, диалоги, меню), уведомления и тема.
import { defineStore } from 'pinia';
import { markRaw, ref, shallowRef, type Component } from 'vue';
import ConfirmDialog from '../components/overlays/ConfirmDialog.vue';

export type ThemeMode = 'system' | 'light' | 'dark';
export type LayerKind = 'sheet' | 'dialog' | 'menu' | 'full';

export interface Layer {
  id: number;
  kind: LayerKind;
  component: Component;
  props: Record<string, unknown>;
  style?: string;
}

export interface Notice { id: number; text: string; error: boolean; action?: [string, () => void] }

export interface ConfirmOptions { title: string; text: string; ok: string; cancel?: string }

const THEME_KEY = 'theme_mode';
const NOTICE_MS = 4000;

export const useUiStore = defineStore('ui', () => {
  const layers = shallowRef<Layer[]>([]);
  const notice = shallowRef<Notice | null>(null);
  const stored = localStorage.getItem(THEME_KEY);
  const themeMode = ref<ThemeMode>(stored === 'light' || stored === 'dark' ? stored : 'system');
  let counter = 0;
  let timer = 0;

  function close(id: number): void {
    layers.value = layers.value.filter((l) => l.id !== id);
  }

  /** Компонент слоя получает проп `close`, чтобы закрыть сам себя. */
  function open(kind: LayerKind, component: Component, props: object = {}, style?: string): () => void {
    const id = ++counter;
    const done = () => close(id);
    layers.value = [...layers.value, { id, kind, component: markRaw(component), props: { ...props, close: done }, style }];
    return done;
  }

  const sheet = (component: Component, props?: object) => open('sheet', component, props);
  const dialog = (component: Component, props?: object) => open('dialog', component, props);

  /** Меню, прижатое к элементу, по которому нажали. */
  function menu(anchor: HTMLElement, component: Component, props?: object): void {
    const app = anchor.closest('#app') ?? document.body;
    const a = anchor.getBoundingClientRect();
    const box = app.getBoundingClientRect();
    // Меню раскрывается вправо от кнопки, а у правого края экрана — влево.
    const side = a.left - box.left + 240 <= box.width
      ? `left:${Math.max(8, a.left - box.left)}px`
      : `right:${Math.max(8, box.right - a.right)}px`;
    const below = box.bottom - a.bottom > 240;
    const vertical = below ? `top:${a.bottom - box.top}px` : `bottom:${box.bottom - a.top}px`;
    open('menu', component, props, `${vertical};${side};max-height:${Math.max(a.top - box.top, box.bottom - a.bottom) - 16}px`);
  }

  function confirm(options: ConfirmOptions): Promise<boolean> {
    return new Promise((done) => dialog(ConfirmDialog, { ...options, done }));
  }

  function snackbar(text: string, error = false, action?: [string, () => void]): void {
    clearTimeout(timer);
    notice.value = { id: ++counter, text, error, action };
    timer = window.setTimeout(() => (notice.value = null), NOTICE_MS);
  }

  function runNoticeAction(): void {
    const run = notice.value?.action?.[1];
    notice.value = null;
    run?.();
  }

  function closeAll(): void {
    layers.value = [];
    notice.value = null;
  }

  function setThemeMode(mode: ThemeMode): void {
    themeMode.value = mode;
    localStorage.setItem(THEME_KEY, mode);
  }

  return { layers, notice, themeMode, open, close, sheet, dialog, menu, confirm, snackbar, runNoticeAction, closeAll, setThemeMode };
});

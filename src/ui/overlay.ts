// Всплывающие слои: шторки снизу, диалоги, меню и уведомления.
import { h, type Child } from '../dom';
import { render } from '../render';
import { notices } from '../state';

export type Close = () => void;

interface Layer {
  id: number;
  kind: 'sheet' | 'dialog' | 'menu' | 'full';
  style?: string;
  content: (close: Close) => Child;
}

let layers: Layer[] = [];
let counter = 0;
let notice: { id: number; text: string; error: boolean; action?: [string, () => void] } | null = null;
let noticeTimer = 0;

export function openLayer(kind: Layer['kind'], content: Layer['content'], style?: string): Close {
  const id = ++counter;
  layers.push({ id, kind, content, style });
  render();
  return () => closeLayer(id);
}

function closeLayer(id: number): void {
  layers = layers.filter((l) => l.id !== id);
  render();
}

export function closeAll(): void {
  layers = [];
  notice = null;
  render();
}

export const sheet = (content: Layer['content']) => openLayer('sheet', content);
export const dialog = (content: Layer['content']) => openLayer('dialog', content);

export function snackbar(text: string, error = false, action?: [string, () => void]): void {
  clearTimeout(noticeTimer);
  notice = { id: ++counter, text, error, action };
  noticeTimer = window.setTimeout(() => {
    notice = null;
    render();
  }, 4000);
  render();
}
notices.show = snackbar;

/** Меню, прижатое к элементу, по которому нажали. */
export function menu(anchor: HTMLElement, content: Layer['content']): void {
  const app = document.getElementById('app') as HTMLElement;
  const a = anchor.getBoundingClientRect();
  const box = app.getBoundingClientRect();
  // Меню раскрывается вправо от кнопки, а у правого края экрана — влево.
  const side = a.left - box.left + 240 <= box.width
    ? `left:${Math.max(8, a.left - box.left)}px`
    : `right:${Math.max(8, box.right - a.right)}px`;
  const below = box.bottom - a.bottom > 240;
  const vertical = below ? `top:${a.bottom - box.top}px` : `bottom:${box.bottom - a.top}px`;
  openLayer('menu', content, `${vertical};${side};max-height:${Math.max(a.top - box.top, box.bottom - a.bottom) - 16}px`);
}

export interface ConfirmOptions {
  title: string;
  text: string;
  ok: string;
  cancel?: string;
}

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    dialog((close) => {
      const done = (value: boolean) => {
        close();
        resolve(value);
      };
      return [
        h('h2', { class: 'dialog-title' }, options.title),
        h('p', { class: 'dialog-text' }, options.text),
        h('div', { class: 'dialog-actions' },
          h('button', { class: 'btn text', onclick: () => done(false) }, options.cancel ?? 'Отмена'),
          h('button', { class: 'btn filled danger', onclick: () => done(true) }, options.ok),
        ),
      ];
    });
  });
}

export function overlayView(): Child {
  return [
    ...layers.map((layer) => {
      const close = () => closeLayer(layer.id);
      const body = h('div', { class: `layer-body ${layer.kind}`, style: layer.style, role: 'dialog' },
        layer.kind === 'sheet' ? h('div', { class: 'sheet-handle' }) : null,
        layer.content(close),
      );
      return h('div', {
        class: `layer ${layer.kind}`,
        key: `layer-${layer.id}`,
        onclick: (e: Event) => {
          if (e.target === e.currentTarget) close();
        },
      }, body);
    }),
    notice
      ? h('div', { class: `snackbar${notice.error ? ' error' : ''}`, key: `notice-${notice.id}`, role: 'status' },
          h('span', null, notice.text),
          notice.action
            ? h('button', {
                class: 'btn text',
                onclick: () => {
                  const run = notice?.action?.[1];
                  notice = null;
                  run?.();
                  render();
                },
              }, notice.action[0])
            : null,
        )
      : null,
  ];
}

document.addEventListener('keydown', (e) => {
  const top = layers.at(-1);
  if (e.key === 'Escape' && top) closeLayer(top.id);
});

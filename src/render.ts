// Перерисовка: изменения состояния собираются в один кадр.
let draw: () => void = () => {};
let queued = false;

export function setRenderer(fn: () => void): void {
  draw = fn;
}

export function render(): void {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    draw();
  });
}

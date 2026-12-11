// Графики на SVG вместо fl_chart: линия баланса, сравнение трат, кольцевая диаграмма.
import { h, svg, type Child } from '../dom';
import { money, fromIso, pad } from '../format';
import { render } from '../render';

export const chartWidth = (): number => Math.min(window.innerWidth, 480) - 32;

const hover: Record<string, number | null> = {};

interface Line { values: number[]; color: string; width: number; dash?: string; fill?: boolean; marker?: 'dot' | 'ring' }

interface LineOptions {
  id: string;
  height: number;
  count: number;
  min: number;
  max: number;
  lines: Line[];
  axis: { index: number; label: string; strong?: boolean }[];
  grid?: number;
  zero?: boolean;
  tooltip: (index: number) => [string, string];
}

function lineChart(o: LineOptions): HTMLElement {
  const w = chartWidth();
  const plot = o.height - 24;
  const x = (i: number) => (o.count <= 1 ? w / 2 : 6 + (i * (w - 12)) / (o.count - 1));
  const y = (v: number) => plot - ((v - o.min) / (o.max - o.min || 1)) * plot;
  const path = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const children: Child[] = [];

  if (o.grid) {
    for (let i = 0; i <= o.grid; i++) {
      const gy = (plot * i) / o.grid;
      children.push(svg('line', { x1: 0, x2: w, y1: gy, y2: gy, class: 'grid-line' }));
    }
  }
  if (o.zero) children.push(svg('line', { x1: 0, x2: w, y1: y(0), y2: y(0), class: 'zero-line' }));
  for (const line of o.lines) {
    if (!line.values.length) continue;
    const last = line.values.length - 1;
    if (line.fill) {
      children.push(svg('path', { d: `${path(line.values)}L${x(last)} ${plot}L${x(0)} ${plot}Z`, fill: `url(#fill-${o.id})` }));
    }
    children.push(svg('path', {
      d: path(line.values), fill: 'none', stroke: line.color, 'stroke-width': line.width,
      'stroke-dasharray': line.dash, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    }));
    if (line.marker) {
      const ring = line.marker === 'ring';
      children.push(svg('circle', {
        cx: x(last), cy: y(line.values[last] as number), r: ring ? 5 : 4,
        fill: ring ? 'var(--surface)' : line.color,
        stroke: ring ? line.color : 'var(--surface)', 'stroke-width': ring ? 3 : 2,
      }));
    }
  }
  for (const tick of o.axis) {
    children.push(svg('text', {
      x: Math.min(w - 12, Math.max(12, x(tick.index))), y: o.height - 6,
      class: `axis${tick.strong ? ' strong' : ''}`, 'text-anchor': 'middle',
    }, tick.label));
  }

  const at = hover[o.id] ?? null;
  if (at !== null) {
    children.push(svg('line', { x1: x(at), x2: x(at), y1: 0, y2: plot, class: 'cursor-line' }));
  }
  const point = (e: PointerEvent) => {
    const box = (e.currentTarget as Element).getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left - 6) / (w - 12)) * (o.count - 1));
    const next = Math.min(o.count - 1, Math.max(0, i));
    if (hover[o.id] !== next) {
      hover[o.id] = next;
      render();
    }
  };
  const leave = () => {
    hover[o.id] = null;
    render();
  };
  const tip = at === null ? null : o.tooltip(at);

  return h('div', { class: 'chart', style: `height:${o.height}px` },
    svg('svg', { width: w, height: o.height, viewBox: `0 0 ${w} ${o.height}`, onpointermove: point, onpointerdown: point, onpointerleave: leave },
      svg('defs', null,
        svg('linearGradient', { id: `fill-${o.id}`, x1: 0, y1: 0, x2: 0, y2: 1 },
          svg('stop', { offset: '0', 'stop-color': 'var(--primary)', 'stop-opacity': 0.22 }),
          svg('stop', { offset: '1', 'stop-color': 'var(--primary)', 'stop-opacity': 0 }))),
      children),
    tip && at !== null
      ? h('div', { class: 'tooltip', style: `left:${Math.min(w - 50, Math.max(50, x(at)))}px` }, h('div', null, tip[0]), h('div', null, tip[1]))
      : null,
  );
}

const shortDay = (iso: string) => {
  const d = fromIso(iso);
  return `${d.getDate()}.${pad(d.getMonth() + 1)}`;
};

export function balanceChart(points: { date: string; balance: number }[]): HTMLElement {
  if (!points.length) return h('div', { class: 'center', style: 'height:200px' }, 'Нет данных');
  const values = points.map((p) => p.balance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const gap = max - min > 0 ? (max - min) * 0.2 : Math.abs(min) * 0.1 + 500;
  const ticks = points.length <= 1 ? 1 : points.length <= 6 ? points.length : 5;
  const indices = Array.from({ length: ticks }, (_, t) => (ticks === 1 ? 0 : Math.round((t * (points.length - 1)) / (ticks - 1))));
  return lineChart({
    id: 'balance', height: 200, count: points.length, min: min - gap, max: max + gap, grid: 3,
    zero: min < 0 && max > 0,
    lines: [{ values, color: 'var(--primary)', width: 2, fill: true, marker: 'dot' }],
    axis: indices.map((i) => ({ index: i, label: shortDay((points[i] as { date: string }).date) })),
    tooltip: (i) => [shortDay((points[i] as { date: string }).date), money(values[i] as number)],
  });
}

export function comparisonChart(current: number[], average: number[], day: number, days: number, accent: string): HTMLElement {
  const top = Math.max(0, ...current, ...average);
  return lineChart({
    id: 'compare', height: 180, count: days, min: 0, max: top > 0 ? top * 1.1 : 1,
    lines: [
      { values: average, color: 'var(--muted-line)', width: 2, dash: '6 5' },
      { values: current, color: accent, width: 3, marker: 'ring' },
    ],
    axis: [...new Set([1, day, days])].map((d) => ({ index: d - 1, label: String(d), strong: d === day })),
    tooltip: (i) => [`${i + 1} числа`, money(current[i] ?? average[i] ?? 0)],
  });
}

/** Кольцо: внутренний радиус 42, толщина 34, зазор 2. */
export function donut(slices: { value: number; color: string }[]): SVGElement {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const radius = 59;
  const length = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 2 : 0;
  let offset = 0;
  return svg('svg', { width: 160, height: 160, viewBox: '0 0 160 160' },
    slices.map((slice) => {
      const part = total ? (slice.value / total) * length : 0;
      const circle = svg('circle', {
        cx: 80, cy: 80, r: radius, fill: 'none', stroke: slice.color, 'stroke-width': 34,
        'stroke-dasharray': `${Math.max(0, part - gap)} ${length}`, 'stroke-dashoffset': -offset,
      });
      offset += part;
      return circle;
    }),
  );
}

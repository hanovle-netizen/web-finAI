const rub = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
export const money = (value: number): string => rub.format(value);
export const whole = (value: number): string => value.toFixed(0);

export const pad = (n: number): string => String(n).padStart(2, '0');

export const toIso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function fromIso(iso: string): Date {
  const [y = 1970, m = 1, d = 1] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const dateRu = (d: Date): string => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;

export const periodOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export function shiftPeriod(period: string, delta: number): string {
  const [y = 1970, m = 1] = period.split('-').map(Number);
  return periodOf(new Date(y, m - 1 + delta, 1));
}

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
const dayMonth = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const shortMonth = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
export const dayTitle = (d: Date): string => dayMonth.format(d);
export const dayTitleYear = (d: Date): string => `${dayMonth.format(d)} ${d.getFullYear()}`;
export const rangeTitle = (from: Date, to: Date): string => `${shortMonth.format(from)} — ${shortMonth.format(to)} ${to.getFullYear()}`;

export const monthTitle = (period: string): string => monthFormat.format(fromIso(`${period}-01`));

export const daysInMonth = (d: Date): number => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();

export const sameDay = (a: Date, b: Date): boolean => toIso(a) === toIso(b);

/** Сервер хранит время создания в UTC без «Z». */
export const serverUtc = (value: string): Date =>
  new Date(/Z$|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);

/** «ЧЧ:ММ:СС» с сервера → «ЧЧ:ММ». */
export const shortTime = (time: string): string => time.slice(0, 5);

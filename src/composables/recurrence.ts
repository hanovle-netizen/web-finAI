// Повторяющиеся платежи и задачи: в какие дни они попадают и как подписываются.
import { daysInMonth, serverUtc } from '../format';
import type { RecurType, RecurringPlan, RecurringTask } from '../types';

export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const RECUR_LABELS: Record<RecurType, string> = { daily: 'Каждый день', weekly: 'Раз в неделю', monthly: 'Раз в месяц' };
export const RECUR_TYPES = Object.keys(RECUR_LABELS) as RecurType[];

export function planMatches(plan: RecurringPlan, day: Date): boolean {
  // План не показывается в месяцах до своего создания.
  const created = serverUtc(plan.created_at);
  if (day < new Date(created.getFullYear(), created.getMonth(), 1)) return false;
  return day.getDate() === Math.min(plan.day_of_month, daysInMonth(day));
}

export function taskMatches(task: RecurringTask, day: Date): boolean {
  if (task.recur_type === 'daily') return true;
  if (task.recur_type === 'weekly') return (day.getDay() || 7) === task.recur_day;
  return day.getDate() === Math.min(task.recur_day ?? 1, daysInMonth(day));
}

export function ruleSubtitle(r: RecurringTask): string {
  const day = r.recur_day === null ? '' : r.recur_type === 'weekly' ? (WEEKDAYS[r.recur_day - 1] ?? '')
    : r.recur_type === 'monthly' ? `${r.recur_day} число` : '';
  return [RECUR_LABELS[r.recur_type], day, r.title ? r.text : ''].filter(Boolean).join(' · ');
}

import type { TaskPriority, TaskStatus, TxType } from '../types';

export const PRIORITY_COLORS: Record<TaskPriority, string> = {
  low: 'var(--income)', medium: '#fdcb6e', high: 'var(--expense)',
};
export const PRIORITY_LABELS: Record<TaskPriority, string> = { low: 'Низкий', medium: 'Средний', high: 'Высокий' };
export const STATUS_LABELS: Record<TaskStatus, string> = { todo: 'К выполнению', in_progress: 'В работе', done: 'Готово' };

export const PRIORITIES = Object.keys(PRIORITY_LABELS) as TaskPriority[];
export const STATUSES = Object.keys(STATUS_LABELS) as TaskStatus[];

export const toneOf = (type: TxType): string => (type === 'income' ? 'var(--income)' : 'var(--expense)');
export const signOf = (type: TxType): string => (type === 'income' ? '+' : '-');

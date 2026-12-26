import { format } from 'date-fns';

/** Index matches Date#getUTCDay(): 0 = Sunday ... 6 = Saturday */
export const DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** Order used by the manual "Day" dropdown (Monday first) */
export const DAY_OPTIONS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

/**
 * Local-timezone `YYYY-MM-DD`.
 *
 * Never use `new Date().toISOString().slice(0, 10)` for user-facing dates:
 * that returns the *UTC* date, which is still "yesterday" between local
 * midnight and the UTC offset (e.g. 00:00–05:29 for IST).
 */
export function toLocalDateStr(d: Date = new Date()): string {
  return format(d, 'yyyy-MM-dd');
}

/** Weekday name for a `YYYY-MM-DD` string (timezone safe, no Date parsing). */
export function getDayFromDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return 'Monday';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return DAYS[dt.getUTCDay()] || 'Monday';
}

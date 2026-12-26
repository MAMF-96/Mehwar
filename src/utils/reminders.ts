import { AppState, CaseFile } from '../types/schema';

export const BACKUP_EVERY_DAYS = 7;
export const CASE_ALERT_DAYS = 7;
const DAY_MS = 86_400_000;

/** Whole days from today to a calendar date, both in local time. Negative when it has passed. */
export function daysUntil(date: string | undefined, now = new Date()): number {
  const [y, m, d] = (date ?? '').slice(0, 10).split('-').map(Number);
  // UTC on both sides: a daylight saving change must not make a day longer or shorter.
  return (Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS;
}

/** Open cases whose next date has passed or comes soon, nearest first. */
export function dueCases(cases: CaseFile[], now = new Date()): CaseFile[] {
  return cases
    .filter((c) => c.status !== 'archived' && c.status !== 'closed' && daysUntil(c.nextDate, now) <= CASE_ALERT_DAYS)
    .sort((a, b) => daysUntil(a.nextDate, now) - daysUntil(b.nextDate, now));
}

export function describeDays(days: number): string {
  if (days < 0) return `فات موعده منذ ${-days} يوم`;
  if (days === 0) return 'اليوم';
  return days === 1 ? 'غداً' : `بعد ${days} يوم`;
}

export function needsBackup(state: AppState, now = Date.now()): boolean {
  if (state.entities.length === 0 && state.cases.length === 0) return false;
  const age = now - Date.parse(state.lastBackupAt ?? '');
  // An unreadable or missing date also needs a backup.
  return !(age < BACKUP_EVERY_DAYS * DAY_MS);
}

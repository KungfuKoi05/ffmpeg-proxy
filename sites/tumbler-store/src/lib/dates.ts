// [v2] Date safety for line 2. The customer picks a real date with a date picker
// (ISO yyyy-mm-dd) and a format. The engraved text is always derived from the ISO
// date on the server, never typed, and the spelled-out date is always shown so
// US vs non-US day/month confusion is caught.

export type DateFormatId = 'DD MON YYYY' | 'MON DD YYYY' | 'MM.DD.YYYY';

export const DATE_FORMATS: { id: DateFormatId; label: string; example: string }[] = [
  { id: 'DD MON YYYY', label: '12 DEC 2026 (recommended)', example: '12 DEC 2026' },
  { id: 'MON DD YYYY', label: 'DEC 12 2026', example: 'DEC 12 2026' },
  { id: 'MM.DD.YYYY', label: '12.12.2026 (month.day.year)', example: '12.12.2026' },
];

export const DEFAULT_DATE_FORMAT: DateFormatId = 'DD MON YYYY';

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number;
}

/** Parses yyyy-mm-dd and checks it is a real calendar date (rejects 2026-02-31). */
export function parseIsoDate(iso: unknown): CalendarDate | null {
  if (typeof iso !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return { year, month, day };
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatEngravedDate(d: CalendarDate, format: DateFormatId): string {
  switch (format) {
    case 'DD MON YYYY':
      return `${pad(d.day)} ${MON[d.month - 1]} ${d.year}`;
    case 'MON DD YYYY':
      return `${MON[d.month - 1]} ${pad(d.day)} ${d.year}`;
    case 'MM.DD.YYYY':
      return `${pad(d.month)}.${pad(d.day)}.${d.year}`;
  }
}

/** "March 4, 2026" — shown under the field and in every confirmation. */
export function spellOutDate(d: CalendarDate): string {
  return `${MONTH_NAMES[d.month - 1]} ${d.day}, ${d.year}`;
}

export function isDateFormat(v: unknown): v is DateFormatId {
  return DATE_FORMATS.some((f) => f.id === v);
}

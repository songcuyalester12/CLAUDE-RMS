/**
 * Calendar days are "YYYY-MM-DD" strings, always meaning a day in Manila.
 * Arithmetic runs in UTC so the visitor's own timezone never shifts a day.
 */
export const TIME_ZONE = "Asia/Manila";

const DAY_MS = 86_400_000;

export function manilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function toUtc(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function fromUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = toUtc(value);
  return !Number.isNaN(date.getTime()) && fromUtc(date) === value;
}

export function addDays(day: string, amount: number): string {
  return fromUtc(new Date(toUtc(day).getTime() + amount * DAY_MS));
}

/** Number of days from `from` to `to`, counting both. */
export function daySpan(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / DAY_MS) + 1;
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** First day of the month `amount` months away. */
export function shiftMonth(day: string, amount: number): string {
  const date = toUtc(startOfMonth(day));
  date.setUTCMonth(date.getUTCMonth() + amount);
  return fromUtc(date);
}

export function dayOfWeek(day: string): number {
  return toUtc(day).getUTCDay();
}

function formatter(options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
  return (day: string) => format.format(toUtc(day));
}

export const formatLongDay = formatter({
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});
export const formatDay = formatter({ month: "short", day: "numeric", year: "numeric" });
export const formatShortDay = formatter({ month: "short", day: "numeric" });
export const formatMonth = formatter({ month: "short", year: "numeric" });
export const formatShortMonth = formatter({ month: "short" });

export function formatRange(from: string, to: string): string {
  if (from === to) return formatDay(from);
  const start = from.slice(0, 4) === to.slice(0, 4) ? formatShortDay(from) : formatDay(from);
  return `${start} – ${formatDay(to)}`;
}

const dateTime = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** A saved moment, such as "Dec 30, 2026, 6:42 PM", in Manila time. */
export function formatDateTime(timestamp: string): string {
  return dateTime.format(new Date(timestamp));
}

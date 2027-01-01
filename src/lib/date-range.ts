import { addDays, isDay, shiftMonth, startOfMonth } from "@/lib/dates";

export const rangePresets = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last-7", label: "Last 7 days" },
  { id: "last-30", label: "Last 30 days" },
  { id: "this-month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "custom", label: "Choose dates" },
] as const;

export const DEFAULT_RANGE = "last-30";

export interface DashboardSearch {
  branch?: string;
  range?: string;
  from?: string;
  to?: string;
}

export interface ResolvedRange {
  preset: string;
  from: string;
  to: string;
}

/** Turns what is in the address bar into real dates; anything invalid falls back to the default. */
export function resolveRange(
  search: DashboardSearch,
  today: string,
  earliestDay: string,
): ResolvedRange {
  switch (search.range) {
    case "today":
      return { preset: "today", from: today, to: today };
    case "yesterday": {
      const day = addDays(today, -1);
      return { preset: "yesterday", from: day, to: day };
    }
    case "last-7":
      return { preset: "last-7", from: addDays(today, -6), to: today };
    case "this-month":
      return { preset: "this-month", from: startOfMonth(today), to: today };
    case "last-month":
      return {
        preset: "last-month",
        from: shiftMonth(today, -1),
        to: addDays(startOfMonth(today), -1),
      };
    case "custom": {
      const { from, to } = search;
      if (from && to && isDay(from) && isDay(to) && from <= to && from >= earliestDay) {
        if (from <= today) return { preset: "custom", from, to: to > today ? today : to };
      }
    }
  }
  return { preset: DEFAULT_RANGE, from: addDays(today, -29), to: today };
}

/** The search values for a chosen period. The default period stays out of the address. */
export function rangeSearch(next: { range: string; from?: string; to?: string }) {
  if (next.range === DEFAULT_RANGE) return {};
  return {
    range: next.range,
    ...(next.range === "custom" && next.from && next.to && { from: next.from, to: next.to }),
  };
}

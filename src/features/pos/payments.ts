/** The ways a bill can be paid, and the arithmetic of sharing it. */
// The last five are the owner's own, such as GrabPay.
export const methods = [
  "cash",
  "gcash",
  "maya",
  "qrph",
  "card",
  "custom1",
  "custom2",
  "custom3",
  "custom4",
  "custom5",
] as const;
export type Method = (typeof methods)[number];

export type PayWay = {
  method: Method;
  label: string;
  enabled: boolean;
};

export const usualWays: readonly PayWay[] = [
  { method: "cash", label: "Cash", enabled: true },
  { method: "gcash", label: "GCash", enabled: true },
  { method: "maya", label: "Maya", enabled: true },
  { method: "qrph", label: "QR Ph", enabled: true },
  { method: "card", label: "Card", enabled: true },
];

const names = new Map<string, string>([
  ...usualWays.map((way) => [way.method, way.label] as const),
  ["mixed", "Mixed"],
]);

/** Keeps the owner's names for receipts and reports. */
export function nameWays(ways: readonly PayWay[]) {
  for (const way of ways) names.set(way.method, way.label);
}

export const methodName = (method: Method | "mixed") => names.get(method) ?? "Other";

/** Report lines for the added ways that took money. */
export function ownWayRows(
  report: Partial<Record<Method, number | undefined>>,
): [string, number][] {
  return methods
    .filter((method) => method.startsWith("custom") && (report[method] ?? 0) !== 0)
    .map((method) => [methodName(method), report[method]!]);
}

/** The first free place for one more way of paying, or null when all five are used. */
export function nextOwnWay(ways: readonly PayWay[]): Method | null {
  const used = new Set(ways.map((way) => way.method));
  return methods.find((method) => method.startsWith("custom") && !used.has(method)) ?? null;
}

/** Shares that add up to exactly the total; any spare centavos go on the first shares. */
export function splitEqually(total: number, people: number): number[] {
  const centavos = Math.round(total * 100);
  const share = Math.floor(centavos / people);
  const spare = centavos - share * people;
  return Array.from({ length: people }, (_, i) => (share + (i < spare ? 1 : 0)) / 100);
}

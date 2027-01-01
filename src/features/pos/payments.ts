/** The ways a bill can be paid, and the arithmetic of sharing it. */
export const methods = ["cash", "gcash", "maya", "qrph", "card"] as const;
export type Method = (typeof methods)[number];

export const methodName: Record<Method | "mixed", string> = {
  cash: "Cash",
  gcash: "GCash",
  maya: "Maya",
  qrph: "QR Ph",
  card: "Card",
  mixed: "Mixed",
};

/** Shares that add up to exactly the total; any spare centavos go on the first shares. */
export function splitEqually(total: number, people: number): number[] {
  const centavos = Math.round(total * 100);
  const share = Math.floor(centavos / people);
  const spare = centavos - share * people;
  return Array.from({ length: people }, (_, i) => (share + (i < spare ? 1 : 0)) / 100);
}

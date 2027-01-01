/** A bundle's normal total, and the price after a discount from it. */
const round = (value: number) => Math.round(value * 100) / 100;

export function normalTotal(
  fixed: readonly { sizeId: string; quantity: number }[],
  choices: readonly { picks: number; perPick: number; sizeIds: readonly string[] }[],
  priceOf: (sizeId: string) => number | null,
): number | null {
  let total = 0;
  for (const part of fixed) {
    const price = priceOf(part.sizeId);
    if (price === null) return null;
    total += price * part.quantity;
  }
  // A choice counts at its cheapest flavor, as the database does.
  for (const choice of choices) {
    const prices = choice.sizeIds.map(priceOf).filter((price) => price !== null);
    if (prices.length === 0) return null;
    total += Math.min(...prices) * choice.picks * choice.perPick;
  }
  return total > 0 ? round(total) : null;
}

export const priceLess = {
  percent: (normal: number, off: number) => round(normal * (1 - off / 100)),
  amount: (normal: number, off: number) => round(normal - off),
};

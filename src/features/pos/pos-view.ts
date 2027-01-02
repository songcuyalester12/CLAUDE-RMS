/** What the cashier screen shows. The photo switch is remembered on each device. */
const key = "pos.show-photos";

export function readShowPhotos(): boolean {
  try {
    return localStorage.getItem(key) !== "no";
  } catch {
    return true;
  }
}

export function writeShowPhotos(show: boolean) {
  try {
    localStorage.setItem(key, show ? "yes" : "no");
  } catch {
    // The switch still works; it is only not remembered.
  }
}

interface Priced {
  price: number;
  regularPrice: number | null;
}

/** Percent off the regular price, or 0 when there is no promo. */
export function promoPercent({ price, regularPrice }: Priced): number {
  return regularPrice && regularPrice > price ? Math.round((1 - price / regularPrice) * 100) : 0;
}

export function promoSavings(lines: readonly (Priced & { cancelled: boolean })[]): number {
  const centavos = lines.reduce(
    (sum, line) =>
      !line.cancelled && line.regularPrice !== null && line.regularPrice > line.price
        ? sum + Math.round((line.regularPrice - line.price) * 100)
        : sum,
    0,
  );
  return centavos / 100;
}

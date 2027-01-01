/** How many more of a dish this order may take. Null when the dish is not counted. */
export function servingsLeft(
  dish: { sizeId: string; left: number | null; leftTakeout: number | null },
  orderType: "dine_in" | "takeout" | "delivery",
  unsent: readonly { sizeId: string }[],
): number | null {
  const left = orderType === "dine_in" ? dish.left : dish.leftTakeout;
  if (left === null) return null;
  return Math.max(left - unsent.filter((line) => line.sizeId === dish.sizeId).length, 0);
}

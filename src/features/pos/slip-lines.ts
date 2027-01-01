import type { SlipLine } from "@/features/printing/slips";

/** Servings as they read on paper: "2 x Adobo" with their amount together. */
export function slipLines(
  lines: readonly {
    id: string;
    name: string;
    price: number;
    amount: number | null;
    note: string | null;
    cancelled: boolean;
  }[],
  quoted?: ReadonlyMap<string, number>,
): SlipLine[] {
  const groups = new Map<string, SlipLine>();
  for (const line of lines) {
    if (line.cancelled) continue;
    const amount = quoted?.get(line.id) ?? line.amount ?? line.price;
    const key = JSON.stringify([line.name, line.note]);
    const group = groups.get(key);
    if (group) {
      group.quantity += 1;
      group.amount += amount;
    } else groups.set(key, { name: line.name, quantity: 1, amount, note: line.note });
  }
  return [...groups.values()];
}

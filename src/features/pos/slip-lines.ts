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
    choices?: readonly string[];
  }[],
  quoted?: ReadonlyMap<string, number>,
): SlipLine[] {
  const groups = new Map<string, SlipLine>();
  for (const line of lines) {
    if (line.cancelled) continue;
    const amount = quoted?.get(line.id) ?? line.amount ?? line.price;
    // The flavors print under the bundle, with any note.
    const note = [...(line.choices ?? []), ...(line.note ? [line.note] : [])].join(", ") || null;
    const key = JSON.stringify([line.name, note]);
    const group = groups.get(key);
    if (group) {
      group.quantity += 1;
      group.amount += amount;
    } else groups.set(key, { name: line.name, quantity: 1, amount, note });
  }
  return [...groups.values()];
}

/** One serving as the kitchen needs it on paper. */
export function kitchenLine(
  line: { name: string; note: string | null; parentId: string | null; parts: string[] },
  all: readonly { id: string; name: string }[],
) {
  return {
    name: line.name,
    note: line.note,
    forDish: all.find((other) => other.id === line.parentId)?.name ?? null,
    parts: line.parts,
  };
}

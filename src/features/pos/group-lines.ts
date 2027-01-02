/** One serving of one dish on an order. */
export interface Serving {
  id: string;
  sizeId: string;
  name: string;
  price: number;
  regularPrice: number | null;
  sent: boolean;
  cancelled: boolean;
  /** The kitchen marked it ready. */
  ready?: boolean;
  note?: string | null;
  /** False when its category is not shown on the Kitchen Screen. */
  inKitchen?: boolean;
  /** The serving this one is an extra for. */
  parentId?: string | null;
  /** The flavors chosen for a bundle: their names, and what to send to order the same again. */
  choices?: string[];
  picks?: { choice_id: string; size_id: string }[];
  /** The answers picked on a single dish. */
  options?: string[];
}

export interface ServingGroup extends Omit<Serving, "id"> {
  ids: string[];
}

/** "3 x Adobo": servings of one dish that share a price and a state, in the order first added. */
export function groupLines(lines: readonly Serving[]): ServingGroup[] {
  const groups = new Map<string, ServingGroup>();
  for (const { id, ...line } of lines) {
    const key = [
      line.sizeId,
      line.price,
      line.regularPrice,
      line.sent,
      line.cancelled,
      line.ready ?? false,
      line.note ?? "",
      line.parentId ?? "",
      (line.choices ?? []).join(","),
    ].join("|");
    const group = groups.get(key);
    if (group) group.ids.push(id);
    else groups.set(key, { ...line, ids: [id] });
  }
  return [...groups.values()];
}

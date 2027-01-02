/** Which items deserve a pop-up, and what to remember for next time. */
export function freshItems<Item extends { id: string; status: string }>(
  items: readonly Item[],
  seen: ReadonlySet<string>,
) {
  // Running out after being low is news too, so the status is part of the key.
  const key = (item: Item) => `${item.id}:${item.status}`;
  return { fresh: items.filter((item) => !seen.has(key(item))), keys: new Set(items.map(key)) };
}

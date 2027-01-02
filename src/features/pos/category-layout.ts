/** Which category buttons the POS shows, and in what order. */
export interface CategorySetting {
  name: string;
  hidden: boolean;
}

/** The saved order first. Categories added since then follow, A to Z and shown. */
export function arrange(
  names: readonly string[],
  layout: readonly CategorySetting[],
): CategorySetting[] {
  const saved = layout.filter((entry) => names.includes(entry.name));
  const fresh = names
    .filter((name) => !saved.some((entry) => entry.name === name))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, hidden: false }));
  return [...saved, ...fresh];
}

/** The list with one entry moved. Nothing changes if that would leave the list. */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (to < 0 || to >= next.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

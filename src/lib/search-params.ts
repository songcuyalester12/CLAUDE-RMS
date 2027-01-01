/** Keeps the named text values from the page address and drops empty ones. */
export function textParams<Key extends string>(
  search: Record<string, unknown>,
  keys: readonly Key[],
): Partial<Record<Key, string>> {
  const result: Partial<Record<Key, string>> = {};
  for (const key of keys) {
    const value = search[key];
    if (typeof value === "string" && value !== "") result[key] = value;
    // The router reads ?q=123 as a number.
    if (typeof value === "number") result[key] = String(value);
  }
  return result;
}

/** Whether a page address holds something the database can look up. */
export function isId(value: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

/** For values the database expects as an id; anything else would make it reject the request. */
export function idParams<Key extends string>(
  search: Record<string, unknown>,
  keys: readonly Key[],
): Partial<Record<Key, string>> {
  const result = textParams(search, keys);
  for (const key of keys) {
    const value = result[key];
    if (value !== undefined && !isId(value)) delete result[key];
  }
  return result;
}

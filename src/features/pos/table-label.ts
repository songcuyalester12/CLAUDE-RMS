/** "Table 4" for a numbered table; a named one, such as "VIP Room", is shown as it is. */
export function tableLabel(name: string | null): string {
  if (name === null) return "No table";
  return /^\d+$/.test(name) ? `Table ${name}` : name;
}

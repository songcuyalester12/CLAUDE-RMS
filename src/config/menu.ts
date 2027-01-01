/** Display names for the fixed menu lists the database uses. The ids match its enum values. */
export const menuKinds = [
  { id: "dish", name: "Dish or drink" },
  { id: "add_on", name: "Add-on" },
  { id: "combo", name: "Combo meal" },
] as const;
export type MenuKind = (typeof menuKinds)[number]["id"];

export function menuKindName(id: string): string {
  return menuKinds.find((kind) => kind.id === id)?.name ?? id;
}

export const menuStatuses = [
  { id: "active", name: "Active" },
  { id: "unavailable", name: "Temporarily unavailable" },
  { id: "inactive", name: "Inactive" },
] as const;
export type MenuStatus = (typeof menuStatuses)[number]["id"];

export function menuStatusName(id: string): string {
  return menuStatuses.find((status) => status.id === id)?.name ?? id;
}

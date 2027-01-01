export const roles = [
  { id: "owner", name: "Owner" },
  { id: "administrator", name: "Administrator" },
  { id: "manager", name: "Restaurant Manager" },
  { id: "cashier", name: "Cashier" },
  { id: "purchasing", name: "Purchasing Officer" },
  { id: "inventory", name: "Inventory Custodian" },
  { id: "kitchen", name: "Kitchen Staff" },
  { id: "waiter", name: "Waiter" },
] as const;

export type RoleId = (typeof roles)[number]["id"];

export function roleName(id: RoleId): string {
  return roles.find((role) => role.id === id)?.name ?? id;
}

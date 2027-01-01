import { z } from "zod";

import type { RoleId } from "@/config/roles";

/** Staff without email log in with a username, stored as an address nobody can receive mail at. */
const STAFF_DOMAIN = "staff.rrms.local";

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9._-]{2,29}$/,
    "Use 3 to 30 letters or numbers, with no spaces. Example: maria.santos",
  );

export function usernameToEmail(username: string): string {
  return `${username.trim().toLowerCase()}@${STAFF_DOMAIN}`;
}

/** Accepts what a person types on the login page: a username or an email address. */
export function toLoginEmail(identifier: string): string {
  const value = identifier.trim().toLowerCase();
  return value.includes("@") ? value : usernameToEmail(value);
}

/** People who can see money or manage staff need a longer password. */
export function minPasswordLength(role: RoleId): number {
  return role === "owner" || role === "administrator" || role === "manager" ? 12 : 8;
}

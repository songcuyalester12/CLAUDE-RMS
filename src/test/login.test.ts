import { describe, expect, it } from "vitest";

import { canOpen, type Access } from "@/features/access/access";
import { toLoginEmail, usernameSchema } from "@/lib/login";

const access: Access = {
  userId: "u",
  fullName: "Maria Santos",
  username: "maria.santos",
  isActive: true,
  mustChangePassword: false,
  role: "cashier",
  actions: {},
  permissions: { dashboard: ["owner", "manager"], "point-of-sale": ["owner", "cashier"] },
  branches: [],
};

describe("employee login", () => {
  it("lets staff log in without an email address", () => {
    expect(toLoginEmail(" Maria.Santos ")).toBe(toLoginEmail("maria.santos"));
    expect(toLoginEmail("Owner@Example.com")).toBe("owner@example.com");
    expect(usernameSchema.safeParse("maria santos").success).toBe(false);
  });

  it("opens only the modules the role is allowed", () => {
    expect(canOpen(access, "point-of-sale", "cashier")).toBe(true);
    expect(canOpen(access, "dashboard", "cashier")).toBe(false);
    expect(canOpen(access, "settings", "cashier")).toBe(false);
  });
});

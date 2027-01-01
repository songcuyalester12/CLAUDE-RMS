import { createContext, useContext, useState, type ReactNode } from "react";

import type { RoleId } from "@/config/roles";
import type { Access, Action } from "./access";

interface AccessContextValue {
  access: Access;
  /** The role whose menu is shown: the person's own, or the one an owner is previewing. */
  shownRole: RoleId;
  previewRole: (role: RoleId) => void;
  /** Whether to show a button or column. The database checks the same permission again. */
  can: (action: Action) => boolean;
}

const AccessContext = createContext<AccessContextValue | null>(null);

/**
 * Decides what the screens show. The database enforces the real limits (row level security),
 * so previewing a role never changes what someone can read or save.
 */
export function AccessProvider({ access, children }: { access: Access; children: ReactNode }) {
  const [preview, setPreview] = useState<RoleId | null>(null);
  const shownRole = access.role === "owner" && preview ? preview : access.role;
  const can = (action: Action) => access.actions[action]?.includes(shownRole) ?? false;
  return (
    <AccessContext.Provider value={{ access, shownRole, previewRole: setPreview, can }}>
      {children}
    </AccessContext.Provider>
  );
}

export function useAccess(): AccessContextValue {
  const value = useContext(AccessContext);
  if (!value) throw new Error("useAccess must be used inside AccessProvider");
  return value;
}

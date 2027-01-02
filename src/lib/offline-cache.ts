/**
 * A copy of what the POS needs to open without internet: who is signed in and what is on sale.
 * Nothing else is kept on the device.
 */
import type { QueryClient, QueryKey } from "@tanstack/react-query";

const STORE = "kahapsay-offline-v1";
const POS_PARTS = ["menu", "categories", "floor", "setup", "shift", "orders", "offlineSetup"];

type Saved = Record<string, { key: QueryKey; data: unknown; at: number }>;

const wanted = (key: QueryKey) =>
  key[0] === "access" || (key[0] === "pos" && POS_PARTS.includes(String(key[1])));

function read(): Saved {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Saved;
  } catch {
    return {};
  }
}

export function forgetSaved() {
  try {
    localStorage.removeItem(STORE);
  } catch {
    // Storage is switched off; there is nothing to forget.
  }
}

export function keepForOffline(client: QueryClient) {
  client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const { queryKey: key, state } = event.query;
    if (!wanted(key)) return;
    let saved = read();
    // Another person on this device starts with a clean copy.
    if (
      key[0] === "access" &&
      Object.values(saved).some((e) => e.key[0] === "access" && e.key[1] !== key[1])
    ) {
      saved = {};
    }
    saved[JSON.stringify(key)] = { key, data: state.data, at: state.dataUpdatedAt };
    try {
      localStorage.setItem(STORE, JSON.stringify(saved));
    } catch {
      // A full or blocked storage only means the POS cannot open offline.
    }
  });
}

/** Puts the copy back. It counts as old, so it is refreshed as soon as there is internet. */
export function restoreSaved(client: QueryClient) {
  for (const entry of Object.values(read())) {
    client.setQueryData(entry.key, entry.data, { updatedAt: entry.at });
  }
}

export function savedAccess(userId: string): unknown {
  return read()[JSON.stringify(["access", userId])]?.data ?? null;
}

/** The person last signed in on this device, if their copy is still here. */
export function savedUserId(): string | null {
  const entry = Object.values(read()).find((e) => e.key[0] === "access");
  return entry ? String(entry.key[1]) : null;
}

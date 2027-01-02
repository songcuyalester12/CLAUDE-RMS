import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";

import { forgetSaved, keepForOffline, restoreSaved, savedAccess } from "./offline-cache";

const menuKey = ["pos", "menu", "b1"];
const accessKey = ["access", "user-1"];

beforeEach(() => localStorage.clear());

const later = () => {
  const client = new QueryClient();
  restoreSaved(client);
  return client;
};

describe("offline copy", () => {
  it("brings the menu and the login details back after the app is closed", async () => {
    const client = new QueryClient();
    keepForOffline(client);
    await client.fetchQuery({ queryKey: menuKey, queryFn: async () => [{ name: "Adobo" }] });
    await client.fetchQuery({ queryKey: accessKey, queryFn: async () => ({ role: "cashier" }) });
    const next = later();
    expect(next.getQueryData(menuKey)).toEqual([{ name: "Adobo" }]);
    expect(savedAccess("user-1")).toEqual({ role: "cashier" });
    expect(savedAccess("someone-else")).toBeNull();
  });

  it("does not keep money reports or other records on the device", async () => {
    const client = new QueryClient();
    keepForOffline(client);
    await client.fetchQuery({ queryKey: ["dashboard"], queryFn: async () => 1 });
    await client.fetchQuery({ queryKey: ["pos", "order", "x"], queryFn: async () => 2 });
    await client.fetchQuery({ queryKey: ["employees"], queryFn: async () => 3 });
    expect(later().getQueryCache().getAll()).toHaveLength(0);
  });

  it("is wiped on sign out", async () => {
    const client = new QueryClient();
    keepForOffline(client);
    await client.fetchQuery({ queryKey: menuKey, queryFn: async () => 1 });
    forgetSaved();
    expect(later().getQueryData(menuKey)).toBeUndefined();
  });

  it("is wiped when a different person signs in", async () => {
    const client = new QueryClient();
    keepForOffline(client);
    await client.fetchQuery({ queryKey: accessKey, queryFn: async () => ({ role: "owner" }) });
    await client.fetchQuery({ queryKey: menuKey, queryFn: async () => 1 });
    await client.fetchQuery({ queryKey: ["access", "user-2"], queryFn: async () => ({}) });
    expect(savedAccess("user-1")).toBeNull();
    expect(later().getQueryData(menuKey)).toBeUndefined();
  });
});

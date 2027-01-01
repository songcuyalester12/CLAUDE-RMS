import { describe, expect, it } from "vitest";

import { groupLines } from "@/features/pos/group-lines";
import { minutesSince, newDishes, ticketsFor, type Ticket } from "@/features/kitchen/tickets";

const line = (id: string, station: "food" | "drinks", ready = false) => ({
  id,
  name: id,
  station,
  sentAt: "2027-01-01T08:00:00Z",
  ready,
  cancelled: false,
  cancelAsked: false,
  parts: [],
});
const ticket = (...lines: ReturnType<typeof line>[]): Ticket => ({
  orderId: "o",
  reference: "OR-1",
  orderType: "dine_in",
  tableNo: "4",
  lines,
});

describe("kitchen tickets", () => {
  it("filters by station and drops an order with nothing left to make there", () => {
    const all = [ticket(line("adobo", "food"), line("sprite", "drinks", true))];
    expect(ticketsFor(all, "all")[0]!.lines).toHaveLength(2);
    expect(ticketsFor(all, "food")[0]!.lines.map((l) => l.id)).toEqual(["adobo"]);
    expect(ticketsFor(all, "drinks")).toEqual([]);
  });

  it("finds dishes not seen before, ignoring ready ones", () => {
    const all = [ticket(line("a", "food"), line("b", "food", true), line("c", "food"))];
    expect(newDishes(all, new Set(["a"]))).toEqual(["c"]);
  });

  it("counts whole minutes and never goes below zero", () => {
    const sent = "2027-01-01T08:00:00Z";
    expect(minutesSince(sent, Date.parse("2027-01-01T08:16:59Z"))).toBe(16);
    expect(minutesSince(sent, Date.parse("2027-01-01T07:59:00Z"))).toBe(0);
  });

  it("keeps ready and not ready servings apart on the order screen", () => {
    const serving = {
      sizeId: "s",
      name: "Adobo",
      price: 1,
      regularPrice: null,
      sent: true,
      cancelled: false,
    };
    expect(
      groupLines([
        { id: "1", ...serving, ready: true },
        { id: "2", ...serving },
      ]),
    ).toHaveLength(2);
  });
});

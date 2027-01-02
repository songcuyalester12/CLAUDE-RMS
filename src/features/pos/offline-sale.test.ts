import { describe, expect, it } from "vitest";

import { buildSale, toOrder } from "./offline-sale";

const serving = (id: string, over = {}) => ({
  id,
  sizeId: "s1",
  name: "Adobo",
  price: 112,
  regularPrice: null,
  sent: false,
  cancelled: false,
  note: null,
  parentId: null,
  choices: [],
  picks: [],
  ...over,
});
const input = {
  branchId: "b",
  orderType: "dine_in" as const,
  tableNo: "4",
  note: "no onions",
  lines: [serving("1"), serving("2", { sizeId: "meal", name: "Family meal", choices: ["Coke"] })],
  combos: new Set(["meal"]),
  setup: { vatRegistered: true, vatRate: 12, servicePct: 10, bundles: { meal: ["2 x Rice"] } },
  holders: [{ name: "Ana Cruz", idNumber: "SC-1", kind: "senior" as const, lineIds: ["1"] }],
  method: "cash" as const,
  received: 500,
  reference: "",
  at: new Date("2027-01-02T10:00:00Z"),
};

describe("buildSale", () => {
  it("prices the servings and keeps what the slips need", () => {
    const sale = buildSale(input);
    expect(sale).toMatchObject({ total: 211.2, service: 19.2, received: 500, reference: null });
    expect(sale.lines[0]).toMatchObject({
      amount: 80,
      applied: "statutory",
      cardholder: { name: "Ana Cruz", id_number: "SC-1", kind: "senior" },
    });
    expect(sale.lines[1]).toMatchObject({ parts: ["2 x Rice", "Coke"], cardholder: null });
  });

  it("refuses cash that is short and GCash without a reference", () => {
    expect(() => buildSale({ ...input, received: 100 })).toThrow("less than the total");
    expect(() => buildSale({ ...input, method: "gcash", reference: "1" })).toThrow("reference");
  });

  it("prints like a paid order under its temporary number", () => {
    const order = toOrder({ ...buildSale(input), ref: "OFF-007" });
    expect(order).toMatchObject({ reference: "OFF-007", status: "paid", total: 211.2 });
    expect(order.lines.every((line) => line.sent)).toBe(true);
    expect(order.payments).toEqual([{ method: "cash", amount: 211.2, reference: null }]);
  });
});

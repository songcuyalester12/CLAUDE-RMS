import { describe, expect, it } from "vitest";

import { encode, textLines } from "@/features/printing/escpos";
import { kitchenJobs, type Printed } from "@/features/printing/kitchen-queue";
import {
  billSlip,
  cancelSlip,
  kitchenSlip,
  orderSlip,
  receiptSlip,
} from "@/features/printing/slips";
import type { Ticket } from "@/features/kitchen/tickets";
import { slipLines } from "@/features/pos/slip-lines";

const header = { name: "Ricardo's Cuisine", details: "Purok 1\nTIN 000", cashier: "Ana Peña" };
const at = new Date("2027-01-02T04:05:00Z");
const text = (rows: Parameters<typeof textLines>[0], width = 32) => textLines(rows, width);

describe("layout", () => {
  it("puts the amount at the right edge and wraps a long name", () => {
    const out = text([{ left: "2 x Crispy Pata with extra garlic rice", right: "P1,250.00" }]);
    expect(out.every((line) => line.length <= 32)).toBe(true);
    expect(out.at(-1)!.endsWith("P1,250.00")).toBe(true);
    expect(out.join(" ")).toContain("garlic rice");
  });
  it("writes only characters a thermal printer knows", () => {
    expect(text([{ text: "Ñora ₱5 café 😀" }])).toEqual(["Nora P5 cafe ?"]);
  });
  it("starts by resetting the printer and ends by feeding the paper", () => {
    const bytes = [...encode([{ text: "Hi" }], 32)];
    expect(bytes.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(bytes.slice(-6)).toEqual([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x01].slice(-6));
  });
});

const lines = [
  { name: "Adobo", quantity: 2, amount: 300, note: "no onions" },
  { name: "Iced Tea", quantity: 1, amount: 45, note: null },
];

describe("bill and receipt", () => {
  const order = {
    reference: "POS-7",
    place: "Table 4",
    lines,
    discount: 0,
    vat: 0,
    service: 34.5,
    total: 379.5,
    at,
  };
  it("lists the dishes, the total and that it is not official", () => {
    const out = text(billSlip(header, order)).join("\n");
    expect(out).toContain("Ricardo's Cuisine");
    expect(out).toContain("TIN 000");
    expect(out).toContain("BILL");
    expect(out).toMatch(/2 x Adobo +300\.00/);
    expect(out).toMatch(/Service charge +34\.50/);
    expect(out).toMatch(/TOTAL +P379\.50/);
    expect(out).toContain("not an official receipt");
    expect(out).toContain("Cashier: Ana Pena");
    expect(out).toContain("12:05"); // Manila time
  });
  it("shows the payments and the change on the receipt", () => {
    const out = text(
      receiptSlip(header, {
        ...order,
        payments: [
          { label: "Cash", amount: 279.5, reference: null },
          { label: "GCash", amount: 100, reference: "ABC1" },
        ],
        received: 500,
        change: 220.5,
      }),
    ).join("\n");
    expect(out).toContain("RECEIPT");
    expect(out).toMatch(/Cash +279\.50/);
    expect(out).toContain("GCash ABC1");
    expect(out).toMatch(/Cash given +500\.00/);
    expect(out).toMatch(/Change +220\.50/);
    expect(out).toContain("not an official receipt");
  });
});

const line = {
  id: "a",
  name: "Adobo",
  station: "food" as const,
  sentAt: "2027-01-02T04:00:00Z",
  ready: false,
  cancelled: false,
  cancelAsked: false,
  parts: [],
  note: null,
  forDish: null,
};
const ticket: Ticket = {
  orderId: "o",
  reference: "POS-7",
  orderType: "dine_in",
  tableNo: "4",
  lines: [line, { ...line, id: "b" }, { ...line, id: "c", note: "spicy" }],
};

describe("kitchen slips", () => {
  it("counts the same dish together, keeps notes apart and shows no price", () => {
    const out = text(kitchenSlip("Table 4", "POS-7", ticket.lines, at)).join("\n");
    expect(out).toContain("Table 4");
    expect(out).toContain("2 x Adobo");
    expect(out).toContain("1 x Adobo");
    expect(out).toContain("spicy");
    expect(out).not.toMatch(/\d\.\d\d|TOTAL/);
  });
  it("says clearly when a dish is cancelled", () => {
    expect(text(cancelSlip("Table 4", "POS-7", [line], at)).join("\n")).toContain("CANCELLED");
  });
  it("does not print what was already waiting when the printer is first set up", () => {
    const { jobs, printed } = kitchenJobs([ticket], null);
    expect(jobs).toEqual([]);
    expect(Object.keys(printed)).toEqual(["a", "b", "c"]);
  });
  it("prints only dishes not printed before, and a cancelled one once", () => {
    const before: Printed = { a: "made", b: "made" };
    const first = kitchenJobs([ticket], before);
    expect(first.jobs.map((job) => [job.kind, job.lines.map((l) => l.id)])).toEqual([
      ["new", ["c"]],
    ]);
    const cancelled = {
      ...ticket,
      lines: ticket.lines.map((l) => (l.id === "a" ? { ...l, cancelled: true } : l)),
    };
    const second = kitchenJobs([cancelled], first.printed);
    expect(second.jobs.map((job) => [job.kind, job.lines.map((l) => l.id)])).toEqual([
      ["cancel", ["a"]],
    ]);
    expect(kitchenJobs([cancelled], second.printed).jobs).toEqual([]);
  });
});

describe("lines on a slip", () => {
  const serving = { name: "Adobo", price: 150, amount: null, note: null, cancelled: false };
  it("counts the same dish together and leaves cancelled ones out", () => {
    expect(
      slipLines([
        { ...serving, id: "a" },
        { ...serving, id: "b" },
        { ...serving, id: "c", note: "spicy" },
        { ...serving, id: "d", cancelled: true },
      ]),
    ).toEqual([
      { name: "Adobo", quantity: 2, amount: 300, note: null },
      { name: "Adobo", quantity: 1, amount: 150, note: "spicy" },
    ]);
  });
  it("uses the quoted price first, then the charged one", () => {
    const lines = [
      { ...serving, id: "a", amount: 120 },
      { ...serving, id: "b" },
    ];
    expect(slipLines(lines, new Map([["b", 100]]))[0]!.amount).toBe(220);
  });
});

it("prints an order slip that cannot be taken for a receipt", () => {
  const text = JSON.stringify(
    orderSlip(
      { name: "Ricardo's", details: "", cashier: "Ana" },
      {
        reference: "New order",
        place: "Table 3",
        lines: [{ name: "Adobo", quantity: 1, amount: 150, note: "Chicken" }],
        discount: 0,
        vat: 0,
        service: 0,
        total: 150,
        at: new Date(),
      },
    ),
  );
  expect(text).toContain("ORDER SLIP");
  expect(text).toContain("Chicken");
  expect(text).toContain("This is not an official receipt.");
});

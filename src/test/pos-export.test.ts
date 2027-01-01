import { describe, expect, it } from "vitest";

import { exportFile, type SalesExport } from "@/features/pos/sales-export";

const data: SalesExport = {
  orders: [],
  dishes: [
    {
      reference: "OR-000001",
      at: "2027-01-01T02:00:00Z",
      dish: "Adobo, large",
      price: 100,
      amount: null,
      discountKind: null,
      note: "=2+2",
      cancelled: true,
    },
  ],
  payments: [
    {
      reference: "OR-000001",
      at: "2027-01-01T02:00:00Z",
      method: "gcash",
      amount: 100,
      paymentReference: "0012345",
    },
  ],
  shifts: [],
};

describe("the sales files", () => {
  it("lists each dish, marking cancelled ones", () => {
    const csv = exportFile(data, "dishes");
    expect(csv.split("\r\n")[0]).toBe("Order,Time,Dish,Price,Charged,Discount,Note,Cancelled");
    expect(csv).toContain(`"Adobo, large",100.00,,,'=2+2,Yes`);
  });

  it("keeps a reference number as it was typed", () => {
    expect(exportFile(data, "payments")).toContain("GCash,100.00,0012345");
  });
});

import { beforeEach, describe, expect, it } from "vitest";

import { addSale, readOutbox, removeSale, uploadOutbox, type SaleDraft } from "./outbox";

const draft = (id: string): SaleDraft => ({
  id,
  at: "2027-01-02T10:00:00.000Z",
  branchId: "b",
  orderType: "takeout",
  tableNo: "",
  note: "",
  lines: [],
  service: 0,
  vat: 0,
  discount: 0,
  total: 100,
  method: "cash",
  received: 100,
  reference: null,
});

beforeEach(() => localStorage.clear());

describe("outbox", () => {
  it("numbers sales OFF-001 onwards and never repeats a number", async () => {
    expect(addSale(draft("1")).ref).toBe("OFF-001");
    await uploadOutbox(async () => null);
    expect(addSale(draft("2")).ref).toBe("OFF-002");
  });

  it("removes a sale only after the server took it", async () => {
    addSale(draft("1"));
    expect(await uploadOutbox(async () => null)).toBe(1);
    expect(readOutbox().sales).toHaveLength(0);
  });

  it("keeps everything when the internet drops", async () => {
    addSale(draft("1"));
    addSale(draft("2"));
    let tries = 0;
    await uploadOutbox(async () => {
      tries += 1;
      return { message: "Failed to fetch", offline: true };
    });
    expect(tries).toBe(1);
    expect(readOutbox().sales).toHaveLength(2);
    expect(readOutbox().sales[0]!.problem).toBeUndefined();
  });

  it("keeps a refused sale with the reason and still sends the others", async () => {
    addSale(draft("1"));
    addSale(draft("2"));
    const sent = await uploadOutbox(async (sale) =>
      sale.id === "1" ? { message: "Open a shift first", offline: false } : null,
    );
    expect(sent).toBe(1);
    expect(readOutbox().sales).toMatchObject([{ id: "1", problem: "Open a shift first" }]);
  });

  it("does not send the same sale twice at once", async () => {
    addSale(draft("1"));
    let tries = 0;
    const slow = async () => {
      tries += 1;
      await new Promise((done) => setTimeout(done, 10));
      return null;
    };
    await Promise.all([uploadOutbox(slow), uploadOutbox(slow)]);
    expect(tries).toBe(1);
  });

  it("can drop a sale the database will never take, without reusing its number", () => {
    addSale(draft("1"));
    removeSale("1");
    expect(readOutbox().sales).toHaveLength(0);
    expect(addSale(draft("2")).ref).toBe("OFF-002");
  });
});

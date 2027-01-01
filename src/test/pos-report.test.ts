import { describe, expect, it } from "vitest";

import { reportCsv, type DailyReport } from "@/features/pos/report";

const report: DailyReport = {
  orders: 2,
  sales: 300,
  discount: 20,
  serviceCharge: 0,
  cash: 250,
  gcash: 50,
  maya: 0,
  qrph: 0,
  card: 0,
  refunds: 0,
  cashOut: 150,
  cancellations: [],
  cashOuts: [{ amount: 150, reason: '=1+1, "ice"', by: "Ana", at: "2027-01-01T02:00:00Z" }],
  shifts: [],
};

describe("the daily report file", () => {
  it("lists the day's totals", () => {
    const csv = reportCsv(report, "2027-01-01");
    expect(csv).toContain("Date,2027-01-01");
    expect(csv).toContain("Total sales,300.00");
    expect(csv).toContain("Cash,250.00");
  });

  it("keeps typed text from running as a spreadsheet formula", () => {
    expect(reportCsv(report, "2027-01-01")).toContain(`"'=1+1, ""ice"""`);
  });
});

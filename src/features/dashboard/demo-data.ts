/**
 * DEMONSTRATION DATA. Nothing here is a real sale, expense or purchase.
 * Figures are generated from the date, so they stay the same on every visit, and are never
 * saved to the database. Only branch names and settings come from there.
 * Replace this file with database reads; the rest of the dashboard stays as it is.
 */
import { addDays, dayOfWeek, daySpan } from "@/lib/dates";
import { count, percent, peso, quantity } from "@/lib/format";
import { includedTax } from "@/lib/tax";
import { summarize } from "./metrics";
import type {
  DailyRecord,
  DashboardAlert,
  DashboardBranch,
  MenuItemSales,
  PurchaseRequest,
} from "./types";

/** The two branches the system starts with; the sample stories below are about these. */
const FOODHUB = "8d3c2e74-51aa-4f0b-8f86-2b9e4d6c3b01";
const CUISINE = "8d3c2e74-51aa-4f0b-8f86-2b9e4d6c3b02";

interface DemoProfile {
  averageDailySales: number;
  foodCostPct: number;
  /** Share of sales from each dish. */
  menu: { name: string; price: number; share: number }[];
}

const defaultProfile: DemoProfile = {
  averageDailySales: 45_000,
  foodCostPct: 33,
  menu: [{ name: "House special", price: 250, share: 0.1 }],
};

const profiles: Record<string, DemoProfile> = {
  [FOODHUB]: {
    averageDailySales: 48_000,
    foodCostPct: 32.2,
    menu: [
      { name: "Beef Tapsilog", price: 195, share: 0.16 },
      { name: "Chicken and Waffles", price: 320, share: 0.12 },
      { name: "Iced Spanish Latte", price: 140, share: 0.1 },
      { name: "Longsilog", price: 185, share: 0.08 },
      { name: "Clubhouse Sandwich", price: 245, share: 0.07 },
    ],
  },
  [CUISINE]: {
    averageDailySales: 66_000,
    foodCostPct: 34.4,
    menu: [
      { name: "Sizzling Sisig", price: 285, share: 0.15 },
      { name: "Crispy Pata", price: 695, share: 0.13 },
      { name: "Chicken Inasal", price: 220, share: 0.11 },
      { name: "Sinigang na Baboy", price: 340, share: 0.1 },
      { name: "Kare-Kare", price: 420, share: 0.08 },
      { name: "Pancit Canton", price: 240, share: 0.06 },
    ],
  },
};

function profileOf(branchId: string): DemoProfile {
  return profiles[branchId] ?? defaultProfile;
}

/** Repeatable number from 0 to 1 for a given text. */
function chance(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

const weekdayFactor = [1.24, 0.84, 0.86, 0.9, 0.96, 1.14, 1.32];
const monthFactor = [0.94, 0.98, 1, 1.03, 1.06, 0.97, 0.93, 0.92, 0.95, 1, 1.04, 1.15];

/** Yesterday's incidents, shared by the figures and the alerts so the two always agree. */
const incidents = {
  cashShortage: { branchId: CUISINE, amount: 850 },
  missingStock: {
    branchId: CUISINE,
    item: "beef shank",
    expected: 18,
    counted: 14.5,
    pricePerKg: 420,
  },
  wastage: { branchId: FOODHUB, amount: 2_150 },
};

function createRecord(branch: DashboardBranch, day: string, today: string): DailyRecord {
  const branchId = branch.id;
  const profile = profileOf(branchId);
  const roll = (name: string) => chance(`${branchId}|${day}|${name}`);
  const month = day.slice(0, 7);
  const ageInYears = daySpan(day, today) / 365;

  const grossSales = Math.round(
    profile.averageDailySales *
      (weekdayFactor[dayOfWeek(day)] ?? 1) *
      (monthFactor[Number(day.slice(5, 7)) - 1] ?? 1) *
      (1 - ageInYears * 0.07) *
      (0.91 + roll("sales") * 0.18),
  );
  const discounts = Math.round(grossSales * (0.04 + roll("discounts") * 0.025));
  const refunds = roll("refunds") > 0.7 ? Math.round(200 + roll("refund-value") * 700) : 0;
  const netSales = grossSales - discounts - refunds;
  const taxes = Math.round(includedTax(netSales, branch.tax));

  const foodCostPct =
    profile.foodCostPct +
    (chance(`${branchId}|${month}`) - 0.5) * 3 +
    (roll("food-cost") - 0.5) * 3.4;
  const fixed = profile.averageDailySales;
  const voidedCount = Math.floor(roll("voided") * 2.6);
  const cancelledCount = Math.floor(roll("cancelled") * 3.8);
  const missingItems = roll("missing") > 0.84 ? 1 + Math.floor(roll("missing-items") * 2) : 0;

  const record: DailyRecord = {
    day,
    branchId,
    grossSales,
    discounts,
    refunds,
    taxes,
    expenses: {
      ingredients: Math.round(((netSales - taxes) * foodCostPct) / 100),
      payroll: Math.round(fixed * 0.21),
      rent: Math.round(fixed * 0.085),
      utilities: Math.round(fixed * (0.055 + roll("utilities") * 0.02)),
      supplies: Math.round(grossSales * 0.034),
      other: Math.round(fixed * (0.025 + roll("other") * 0.035)),
    },
    wastageCost: Math.round(netSales * (0.007 + roll("wastage") * 0.01)),
    cashShortage: roll("cash") > 0.8 ? 50 + Math.round(roll("cash-value") * 45) * 10 : 0,
    inventoryDiscrepancyItems: missingItems,
    inventoryDiscrepancyCost: missingItems * Math.round(180 + roll("missing-value") * 700),
    cancelledCount,
    voidedCount,
    voidedValue: voidedCount * Math.round(190 + roll("voided-value") * 480),
  };

  if (day === addDays(today, -1)) {
    const { cashShortage, missingStock, wastage } = incidents;
    if (branchId === cashShortage.branchId) record.cashShortage = cashShortage.amount;
    if (branchId === missingStock.branchId) {
      record.inventoryDiscrepancyItems = 1;
      record.inventoryDiscrepancyCost =
        (missingStock.expected - missingStock.counted) * missingStock.pricePerKg;
    }
    if (branchId === wastage.branchId) record.wastageCost = wastage.amount;
  }
  return record;
}

export function demoRecords(
  branches: DashboardBranch[],
  from: string,
  today: string,
): DailyRecord[] {
  const records: DailyRecord[] = [];
  for (let day = from; day <= today; day = addDays(day, 1)) {
    for (const branch of branches) records.push(createRecord(branch, day, today));
  }
  return records;
}

export const demoPurchaseRequests: PurchaseRequest[] = [
  { id: "PR-1048", branchId: CUISINE, item: "Pork belly, 40 kg", amount: 14_400 },
  { id: "PR-1049", branchId: FOODHUB, item: "Cooking oil, 30 L", amount: 2_940 },
  { id: "PR-1050", branchId: CUISINE, item: "Chicken legs, 35 kg", amount: 6_300 },
  { id: "PR-1051", branchId: FOODHUB, item: "Eggs, 360 pcs", amount: 3_060 },
];

export function demoTopItems(records: DailyRecord[]): MenuItemSales[] {
  const salesByBranch = new Map<string, number>();
  for (const record of records) {
    const total = salesByBranch.get(record.branchId) ?? 0;
    salesByBranch.set(record.branchId, total + record.grossSales);
  }
  return [...salesByBranch]
    .flatMap(([branchId, sales]) =>
      profileOf(branchId).menu.map((item) => {
        const sold = Math.round((sales * item.share) / item.price);
        return { name: item.name, quantity: sold, sales: sold * item.price };
      }),
    )
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 6);
}

export function demoAlerts(
  records: DailyRecord[],
  branches: DashboardBranch[],
  today: string,
): DashboardAlert[] {
  const { cashShortage, missingStock, wastage } = incidents;
  const yesterday = addDays(today, -1);
  const wastageDay = summarize(
    records.filter((r) => r.day === yesterday && r.branchId === wastage.branchId),
  );
  const wastagePct = wastageDay.netSales ? (wastage.amount / wastageDay.netSales) * 100 : 0;
  const wastageLimit =
    branches.find((branch) => branch.id === wastage.branchId)?.wastageLimitPct ?? 0;
  const missing = missingStock.expected - missingStock.counted;

  const pending = [...branches].reverse().flatMap((branch): DashboardAlert[] => {
    const requests = demoPurchaseRequests.filter((request) => request.branchId === branch.id);
    if (requests.length === 0) return [];
    const total = requests.reduce((amount, request) => amount + request.amount, 0);
    return [
      {
        id: `pending-${branch.id}`,
        level: "info",
        kind: "Purchase requests waiting",
        detail: `${count(requests.length)} requests worth ${peso(total)} need your approval.`,
        branchId: branch.id,
        when: "3 hours ago",
        moduleId: "purchasing",
      },
    ];
  });

  return [
    {
      id: "low-pork",
      level: "urgent",
      kind: "Low inventory",
      detail: `Pork belly is down to ${quantity(4.2, "kg")}. Reorder level is ${quantity(15, "kg")}.`,
      branchId: CUISINE,
      when: "12 minutes ago",
      moduleId: "inventory",
    },
    {
      id: "price-oil",
      level: "warning",
      kind: "Unusual purchase price",
      detail: `Cooking oil was quoted at ${peso(98)} per L. The usual price is ${peso(82)}.`,
      branchId: FOODHUB,
      when: "2 hours ago",
      moduleId: "suppliers",
    },
    ...pending,
    {
      id: "cash-short",
      level: "urgent",
      kind: "Cash discrepancy",
      detail: `The evening cash drawer was short by ${peso(cashShortage.amount)}.`,
      branchId: cashShortage.branchId,
      when: "Yesterday",
      moduleId: "cash-reconciliation",
    },
    {
      id: "missing-beef",
      level: "urgent",
      kind: "Missing ingredients",
      detail: `${quantity(missing, "kg")} of ${missingStock.item} is unaccounted for, worth ${peso(missing * missingStock.pricePerKg)}.`,
      branchId: missingStock.branchId,
      when: "Yesterday",
      moduleId: "inventory",
    },
    {
      id: "wastage-high",
      level: "warning",
      kind: "Excessive food wastage",
      detail: `${peso(wastage.amount)} was wasted, ${percent(wastagePct)} of net sales. The limit is ${percent(wastageLimit, 0)}.`,
      branchId: wastage.branchId,
      when: "Yesterday",
      moduleId: "wastage",
    },
  ];
}

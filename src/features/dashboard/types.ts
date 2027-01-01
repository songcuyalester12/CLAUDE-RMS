import type { ModuleId } from "@/config/modules";
import type { TaxSettings } from "@/lib/tax";

export const expenseCategories = [
  { key: "ingredients", label: "Ingredients" },
  { key: "payroll", label: "Payroll" },
  { key: "rent", label: "Rent" },
  { key: "utilities", label: "Utilities and gas" },
  { key: "supplies", label: "Supplies and packaging" },
  { key: "other", label: "Other" },
] as const;

export type ExpenseKey = (typeof expenseCategories)[number]["key"];

/** A branch as the dashboard needs it. */
export interface DashboardBranch {
  id: string;
  label: string;
  tax: TaxSettings;
  targetFoodCostPct: number;
  wastageLimitPct: number;
}

/** One branch on one day. The database version of the dashboard only has to supply these. */
export interface DailyRecord {
  day: string;
  branchId: string;
  grossSales: number;
  discounts: number;
  refunds: number;
  /** VAT inside the prices customers paid, after discounts and refunds. */
  taxes: number;
  /** Ingredients include the cost of wasted food. */
  expenses: Record<ExpenseKey, number>;
  wastageCost: number;
  cashShortage: number;
  inventoryDiscrepancyItems: number;
  inventoryDiscrepancyCost: number;
  cancelledCount: number;
  voidedCount: number;
  voidedValue: number;
}

export interface Totals {
  grossSales: number;
  discounts: number;
  refunds: number;
  /** Gross sales less discounts and refunds, VAT still included. */
  netSales: number;
  taxes: number;
  /** Net sales less taxes: what the business keeps. */
  netRevenue: number;
  expenses: Record<ExpenseKey, number>;
  totalExpenses: number;
  operatingProfit: number;
  /** null when there were no sales to compare with. */
  foodCostPct: number | null;
  wastageCost: number;
  cashShortage: number;
  cashShortageCount: number;
  inventoryDiscrepancyItems: number;
  inventoryDiscrepancyCost: number;
  cancelledCount: number;
  voidedCount: number;
  voidedValue: number;
}

export interface PurchaseRequest {
  id: string;
  branchId: string;
  item: string;
  amount: number;
}

export type AlertLevel = "urgent" | "warning" | "info";

export interface DashboardAlert {
  id: string;
  level: AlertLevel;
  kind: string;
  detail: string;
  branchId: string;
  when: string;
  moduleId: ModuleId;
}

export interface MenuItemSales {
  name: string;
  quantity: number;
  sales: number;
}

export interface TrendPoint {
  label: string;
  /** Full dates covered by the point, for tooltips. */
  period: string;
  grossSales: number;
  netSales: number;
  foodCostPct: number | null;
}

export interface MonthPoint {
  label: string;
  period: string;
  grossSales: number;
  isCurrent: boolean;
}

export interface DashboardData {
  today: string;
  earliestDay: string;
  /** Branches this person may see, for the branch filter. */
  branches: DashboardBranch[];
  branchId: string;
  targetFoodCostPct: number;
  range: { preset: string; from: string; to: string };
  todayTotals: Totals;
  /** Percentage change from the same weekday last week. */
  todayChange: number | null;
  monthSales: number;
  monthFrom: string;
  /** Percentage change from the same days of last month. */
  monthChange: number | null;
  period: Totals;
  expensesChange: number | null;
  profitChange: number | null;
  pendingPurchases: { count: number; amount: number };
  trend: TrendPoint[];
  trendUnit: "day" | "week";
  trendRange: { from: string; to: string };
  months: MonthPoint[];
  topItems: MenuItemSales[];
  alerts: DashboardAlert[];
}

import {
  ArrowLeftRight,
  BookOpen,
  Boxes,
  Calculator,
  ChartColumn,
  ChefHat,
  Clock,
  CookingPot,
  HandCoins,
  History,
  LayoutDashboard,
  PackageCheck,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  Wallet,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

interface ModuleDefinition {
  id: string;
  to: string;
  title: string;
  group: string;
  icon: LucideIcon;
  summary: string;
  /** What the finished page will let people do. Shown on the placeholder page. */
  planned: readonly string[];
}

/**
 * The single list behind the sidebar, page titles and placeholder pages.
 * Which roles may open a module is stored in the database (role_modules), keyed by this id.
 */
export const modules = [
  {
    id: "dashboard",
    to: "/",
    title: "Dashboard",
    group: "Overview",
    icon: LayoutDashboard,
    summary: "Sales, costs, profit and leakages for every branch.",
    planned: [],
  },
  {
    id: "point-of-sale",
    to: "/point-of-sale",
    title: "Point of Sale",
    group: "Sales",
    icon: Store,
    summary: "Take orders and record every sale, so nothing leaves the kitchen unbilled.",
    planned: [],
  },
  {
    id: "menu-management",
    to: "/menu-management",
    title: "Menu Management",
    group: "Sales",
    icon: UtensilsCrossed,
    summary: "Keep dishes, categories and prices correct in every branch.",
    planned: [],
  },
  {
    id: "inventory",
    to: "/inventory",
    title: "Inventory",
    group: "Stock",
    icon: Boxes,
    summary: "Know what each branch has, and what is missing.",
    planned: [],
  },
  {
    id: "purchasing",
    to: "/purchasing",
    title: "Purchasing",
    group: "Stock",
    icon: ShoppingCart,
    summary: "Request, approve and order ingredients before any money is spent.",
    planned: [],
  },
  {
    id: "suppliers",
    to: "/suppliers",
    title: "Suppliers",
    group: "Stock",
    icon: Truck,
    summary: "Keep supplier details and compare the prices they give you.",
    planned: [],
  },
  {
    id: "stock-receiving",
    to: "/stock-receiving",
    title: "Stock Receiving",
    group: "Stock",
    icon: PackageCheck,
    summary: "Check deliveries against the order before accepting them.",
    planned: [],
  },
  {
    id: "stock-transfers",
    to: "/stock-transfers",
    title: "Stock Transfers",
    group: "Stock",
    icon: ArrowLeftRight,
    summary: "Move stock between branches without losing track of it.",
    planned: [
      "Send ingredients from one branch to another",
      "Confirm what arrived at the receiving branch",
      "Flag differences between sent and received quantities",
      "See every transfer still on the way",
    ],
  },
  {
    id: "kitchen-screen",
    to: "/kitchen-screen",
    title: "Kitchen Screen",
    group: "Kitchen",
    icon: ChefHat,
    summary: "See what to make, oldest first, and mark each dish ready.",
    planned: [],
  },
  {
    id: "recipe-management",
    to: "/recipe-management",
    title: "Recipe Management",
    group: "Kitchen",
    icon: BookOpen,
    summary: "Set the exact ingredients and portions for every dish.",
    planned: [],
  },
  {
    id: "food-costing",
    to: "/food-costing",
    title: "Food Costing",
    group: "Kitchen",
    icon: Calculator,
    summary: "See what each dish costs to make and what it earns.",
    planned: [],
  },
  {
    id: "wastage",
    to: "/wastage",
    title: "Wastage",
    group: "Kitchen",
    icon: Trash2,
    summary: "Record spoiled, burnt and returned food, with its cost.",
    planned: [
      "Record wasted items with quantity and reason",
      "Attach a photo and the name of the person reporting",
      "See the cost of wastage per day and branch",
      "Find the items wasted most often",
    ],
  },
  {
    id: "employee-meals",
    to: "/employee-meals",
    title: "Employee Meals",
    group: "Kitchen",
    icon: CookingPot,
    summary: "Record staff meals separately from sales and wastage.",
    planned: [
      "Record meals per employee and shift",
      "Set a meal allowance",
      "Deduct meal ingredients from stock",
      "See the monthly cost of staff meals",
    ],
  },
  {
    id: "expenses",
    to: "/expenses",
    title: "Expenses",
    group: "Finance",
    icon: Receipt,
    summary: "Record every peso spent outside ingredient purchases.",
    planned: [
      "Record rent, utilities, payroll and repairs",
      "Attach receipts",
      "Track petty cash",
      "Compare spending with a monthly budget",
    ],
  },
  {
    id: "cash-reconciliation",
    to: "/cash-reconciliation",
    title: "Cash Reconciliation",
    group: "Finance",
    icon: HandCoins,
    summary: "Compare counted cash with recorded sales at the end of each shift.",
    planned: [
      "Record opening cash and closing count by bill and coin",
      "Compare cash, card and e-wallet totals with sales",
      "Show shortages and overages per cashier",
      "Require a manager to confirm each closing",
    ],
  },
  {
    id: "reports",
    to: "/reports",
    title: "Reports",
    group: "Finance",
    icon: ChartColumn,
    summary: "Review sales, costs and leakages, and compare branches.",
    planned: [
      "Sales, expense and profit reports",
      "Inventory shortage and wastage reports",
      "Side-by-side branch comparison",
      "Print or download any report",
    ],
  },
  {
    id: "payroll",
    to: "/payroll",
    title: "Weekly Salary",
    group: "Finance",
    icon: Wallet,
    summary: "Pay for each week from the time clock, with deductions and payslips.",
    planned: [],
  },
  {
    id: "time-clock",
    to: "/time-clock",
    title: "Time Clock",
    group: "Administration",
    icon: Clock,
    summary: "Staff time in and out, breaks, lateness and hours worked.",
    planned: [],
  },
  {
    id: "employee-management",
    to: "/employee-management",
    title: "Employee Management",
    group: "Administration",
    icon: Users,
    summary: "Manage staff records and what each person can open.",
    planned: [
      "Add employees and assign them to a branch",
      "Give each person a role",
      "Record shifts and attendance",
      "Remove access when someone leaves",
    ],
  },
  {
    id: "audit-logs",
    to: "/audit-logs",
    title: "Audit Logs",
    group: "Administration",
    icon: History,
    summary: "See who did what, and when.",
    planned: [
      "List every void, discount, price change and stock edit",
      "Search by person, date or branch",
      "Compare values before and after a change",
      "Keep entries that nobody can edit or delete",
    ],
  },
  {
    id: "settings",
    to: "/settings",
    title: "Settings",
    group: "Administration",
    icon: Settings,
    summary: "Set up your restaurants, targets and alert limits.",
    planned: [
      "Add restaurants and branches",
      "Set food cost targets and wastage limits",
      "Choose when alerts are raised",
      "Set receipt details and discounts",
    ],
  },
] as const satisfies readonly ModuleDefinition[];

export type AppModule = (typeof modules)[number];
export type ModuleId = AppModule["id"];

export function getModule(id: ModuleId): AppModule {
  const found = modules.find((module) => module.id === id);
  if (!found) throw new Error(`Unknown module: ${id}`);
  return found;
}

/** The module a page belongs to, so /inventory/counts follows the same access rule as /inventory. */
export function moduleForPath(pathname: string): AppModule | undefined {
  return modules.find(
    (module) =>
      pathname === module.to || (module.to !== "/" && pathname.startsWith(`${module.to}/`)),
  );
}

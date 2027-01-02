import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { BrandMark } from "@/components/layout/brand-mark";
import { UserMenu } from "@/components/layout/user-menu";
import { useClosedMenu } from "@/components/layout/use-closed-menu";
import { ViewAs } from "@/components/layout/view-as";
import { FormDialog } from "@/components/shared/form-dialog";
import { EmptyNote } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { pesoExact } from "@/lib/format";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { PrinterButton } from "@/features/printing/printer-button";
import { RestockList, RestockSettings } from "@/features/restock/restock";
import { ConfirmDiscard } from "./confirm-discard";
import { ManagerPage } from "./manager-page";
import { CashExpenseForm } from "./expense-form";
import { OrderList } from "./order-list";
import { PayWaysSettings } from "./pay-ways-settings";
import { OrderScreen } from "./order-screen";
import { ClaimList } from "./claim-list";
import { StaffMealButton } from "@/features/staff-meal/staff-meal-button";
import { RequestList } from "./floor";
import { TableMap } from "./table-map";
import {
  ordersQuery,
  overviewQuery,
  requestsQuery,
  claimsQuery,
  posMenuQuery,
  setupQuery,
  shiftQuery,
} from "./pos-service";
import { ShiftPage } from "./shift-page";

type View = "order" | "list" | "cancelled" | "tables" | "requests" | "shift" | "manager";

export function PosPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [view, setView] = useState<View>("order");
  // A new id for every new order, so that saving it twice records it once.
  const [orderId, setOrderId] = useState<string>(() => crypto.randomUUID());
  const orders = useQuery({ ...ordersQuery(branchId), enabled: branchId !== "" });
  const overview = useQuery({
    ...overviewQuery(branchId),
    enabled: branchId !== "" && can("pos.manage"),
  });

  const shift = useQuery({ ...shiftQuery(branchId), enabled: branchId !== "" && can("pos.pay") });
  const setup = useQuery({ ...setupQuery(branchId), enabled: branchId !== "" });
  const requests = useQuery({ ...requestsQuery(branchId), enabled: branchId !== "" });
  const menu = useQuery(posMenuQuery(branchId));
  const claims = useQuery({
    ...claimsQuery(branchId),
    enabled: branchId !== "" && can("pos.pay"),
  });
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().toISOString()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // The cashier needs the width, so the menu folds to icons here and opens again on leaving.
  useClosedMenu();

  const [startTable, setStartTable] = useState<string | undefined>(undefined);

  // Dishes picked but not saved would be lost by opening another order, so ask first.
  const [unsaved, setUnsaved] = useState(false);
  const [waitingFor, setWaitingFor] = useState<(() => void) | null>(null);
  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  const open = orders.data?.filter((order) => order.status === "open") ?? [];
  // An order waiting for the manager cannot be paid, so it leaves the good list until decided.
  const isCancelled = (order: { status: string; cancelWaiting: boolean }) =>
    order.cancelWaiting || order.status === "cancelled";
  const good = orders.data?.filter((order) => !isCancelled(order)) ?? [];
  const cancelled = orders.data?.filter(isCancelled) ?? [];
  // Waiting ones first, because they still need the manager.
  cancelled.sort((a, b) => Number(b.cancelWaiting) - Number(a.cancelWaiting));
  const cancelWaiting = cancelled.filter((order) => order.cancelWaiting).length;
  const goodOpen = good.filter((order) => order.status === "open");
  const ready = goodOpen.reduce((sum, order) => sum + order.ready, 0);
  const waiting = (requests.data?.length ?? 0) + (claims.data?.length ?? 0);
  const tabs: { id: View; label: string }[] = [
    { id: "order", label: "Order" },
    { id: "list", label: `Orders (${goodOpen.length}${ready ? `, ${ready} ready` : ""})` },
    {
      id: "cancelled",
      label: cancelWaiting ? `Cancelled (${cancelWaiting} waiting)` : "Cancelled",
    },
    ...(setup.data?.tableCount ? [{ id: "tables" as const, label: "Tables" }] : []),
    ...(waiting ? [{ id: "requests" as const, label: `Customer orders (${waiting})` }] : []),
    ...(can("pos.pay")
      ? [{ id: "shift" as const, label: shift.data === null ? "Shift (not open)" : "Shift" }]
      : []),
    ...(can("pos.manage")
      ? [
          {
            id: "manager" as const,
            label: `Manager (${overview.data?.waiting.length ?? 0} waiting)`,
          },
        ]
      : []),
  ];

  function leave(action: () => void) {
    if (unsaved) setWaitingFor(() => action);
    else action();
  }

  function show(id: string, table?: string) {
    if (id === orderId) return setView("order");
    leave(() => {
      setStartTable(table);
      setOrderId(id);
      setView("order");
    });
  }

  // Tabs used all day stay on the bar; the rest wait behind More.
  const onBar: View[] = ["order", "list", "tables", "requests", "shift"];
  const inMore = tabs.filter((tab) => !onBar.includes(tab.id));
  const attention = cancelWaiting + (overview.data?.waiting.length ?? 0);
  const tabClass = (id: View) =>
    cn(
      "h-12 shrink-0 border-b-4 border-transparent px-2 text-sm font-semibold whitespace-nowrap text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
      view === id && "border-brand text-brand",
    );

  return (
    <div className="flex flex-col gap-2 lg:min-h-0 lg:flex-1 lg:gap-0">
      <div className="flex flex-wrap items-center gap-1.5 border-b bg-card px-2 py-0.5">
        <h1 className="sr-only">Point of Sale</h1>
        <SidebarTrigger
          className="hidden size-11 border lg:inline-flex [&_svg]:size-5"
          aria-label="Show or hide the menu"
        />
        <BrandMark className="size-9" />
        {tabs
          .filter((tab) => onBar.includes(tab.id))
          .map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={tabClass(tab.id)}
              aria-pressed={view === tab.id}
              onClick={() => setView(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        <FormDialog
          title="More"
          trigger={
            <button
              type="button"
              className={cn(
                tabClass(view),
                onBar.includes(view) && "border-transparent text-muted-foreground",
              )}
            >
              More ▾
              {attention > 0 && (
                <span className="ml-1 rounded-full bg-destructive px-1.5 text-destructive-foreground">
                  {attention}
                </span>
              )}
            </button>
          }
        >
          {(close) => (
            <div className="grid gap-2">
              {inMore.map((tab) => (
                <Button
                  key={tab.id}
                  variant={view === tab.id ? "default" : "outline"}
                  className="h-11"
                  onClick={() => {
                    setView(tab.id);
                    close();
                  }}
                >
                  {tab.label}
                </Button>
              ))}
              {can("staff_meal.record") && <StaffMealButton branchId={branchId} />}
              {access.role === "owner" && <PayWaysSettings branchId={branchId} />}
              {can("pos.manage") && <RestockSettings branchId={branchId} />}
              {branches.length > 1 && (
                <SelectField
                  label="Branch"
                  value={branchId}
                  options={branches.map((branch) => ({
                    value: branch.id,
                    label: branchLabel(branch, access.branches),
                  }))}
                  onChange={(next) =>
                    leave(() => {
                      setBranchId(next);
                      setOrderId(crypto.randomUUID());
                    })
                  }
                />
              )}
              <div className="flex items-center justify-end gap-2">
                <ViewAs />
              </div>
              <p className="text-sm text-muted-foreground">
                {formatDateTime(now)} • {access.fullName}
              </p>
            </div>
          )}
        </FormDialog>
        <div className="relative min-w-20 flex-1">
          <Search
            className="pointer-events-none absolute top-3.5 left-2.5 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search dish name"
            className="h-11 bg-card pr-1 pl-8 text-base"
            placeholder="Search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setView("order");
            }}
          />
        </div>
        <RestockList key={branchId} branchId={branchId} station="counter" compact />
        <PrinterButton counter />
        {shift.data && !shift.data.closedAt && (
          <FormDialog
            title="Expense"
            description="Cash taken from the drawer to buy something."
            trigger={
              <Button variant="outline" className="h-11 px-3">
                Expense
              </Button>
            }
          >
            {(close) => <CashExpenseForm shiftId={shift.data!.id} onSaved={close} />}
          </FormDialog>
        )}
        <Button className="h-11 px-3" onClick={() => show(crypto.randomUUID())}>
          <Plus aria-hidden="true" /> New
          <span className="sr-only xl:not-sr-only"> order</span>
        </Button>
        <div className="hidden lg:block">
          <UserMenu />
        </div>
      </div>
      {view !== "requests" && claims.data?.[0] && (
        <button
          type="button"
          className="flex min-h-11 w-full shrink-0 flex-wrap items-center gap-2 rounded-lg border-2 border-success bg-card px-4 py-2 text-left"
          onClick={() => setView("requests")}
        >
          <span className="rounded bg-success px-2 text-sm font-semibold text-white">FREE</span>
          <span className="font-medium">
            {claims.data[0].member} chose a free {claims.data[0].item}.
          </span>
          <span className="ml-auto font-semibold text-brand">Open</span>
        </button>
      )}

      {/* Kept while another tab is open, so dishes not yet saved are not lost. */}
      <div className="lg:min-h-0 lg:flex-1" hidden={view !== "order"}>
        <OrderScreen
          key={orderId}
          id={orderId}
          branchId={branchId}
          onUnsaved={setUnsaved}
          onOpen={show}
          startTable={startTable}
          search={search}
        />
      </div>
      {view !== "order" && (
        <div className="space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-3">
          {view === "list" && (
            <OrderList
              orders={good}
              empty={orders.error?.message ?? "No open orders, and nothing paid in the last week."}
              onOpen={show}
            />
          )}
          {view === "cancelled" && (
            <OrderList
              orders={cancelled}
              empty={orders.error?.message ?? "No cancelled orders in the last week."}
              onOpen={show}
            />
          )}
          {view === "tables" && (
            <TableMap
              key={branchId}
              branchId={branchId}
              orders={open}
              onOpen={show}
              onNew={(table) => show(crypto.randomUUID(), table)}
            />
          )}
          {view === "requests" && (
            <div className="space-y-3">
              <ClaimList
                claims={claims.data ?? []}
                orders={open}
                menu={menu.data ?? []}
                onAccepted={show}
              />
              {(requests.data?.length || !claims.data?.length) && (
                <RequestList requests={requests.data ?? []} onAccepted={show} />
              )}
            </div>
          )}
          {view === "shift" && can("pos.pay") && <ShiftPage key={branchId} branchId={branchId} />}
          {view === "manager" && can("pos.manage") && <ManagerPage branchId={branchId} />}
        </div>
      )}
      <ConfirmDiscard
        unsaved={unsaved}
        waiting={waitingFor !== null}
        onStay={() => setWaitingFor(null)}
        onDiscard={() => {
          waitingFor?.();
          setWaitingFor(null);
        }}
      />
    </div>
  );
}

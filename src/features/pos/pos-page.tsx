import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { BrandMark } from "@/components/layout/brand-mark";
import { EmptyNote } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSidebar } from "@/components/ui/sidebar";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { pesoExact } from "@/lib/format";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { PrinterButton } from "@/features/printing/printer-button";
import { RestockList, RestockSettings } from "@/features/restock/restock";
import { ConfirmDiscard } from "./confirm-discard";
import { ManagerPage } from "./manager-page";
import { OrderScreen } from "./order-screen";
import { ClaimList } from "./claim-list";
import { StaffMealButton } from "@/features/staff-meal/staff-meal-button";
import { RequestList } from "./floor";
import { TableMap } from "./table-map";
import {
  orderPlace,
  ordersQuery,
  overviewQuery,
  requestsQuery,
  claimsQuery,
  setupQuery,
  shiftQuery,
} from "./pos-service";
import { ShiftPage } from "./shift-page";

type View = "order" | "list" | "tables" | "requests" | "shift" | "manager";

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
  const sidebar = useSidebar();
  const menu = useRef(sidebar);
  menu.current = sidebar;
  useEffect(() => {
    const wasOpen = menu.current.open;
    menu.current.setOpen(false);
    return () => menu.current.setOpen(wasOpen);
  }, []);

  const [startTable, setStartTable] = useState<string | undefined>(undefined);

  // Dishes picked but not saved would be lost by opening another order, so ask first.
  const [unsaved, setUnsaved] = useState(false);
  const [waitingFor, setWaitingFor] = useState<(() => void) | null>(null);
  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  const open = orders.data?.filter((order) => order.status === "open") ?? [];
  const ready = open.reduce((sum, order) => sum + order.ready, 0);
  const waiting = (requests.data?.length ?? 0) + (claims.data?.length ?? 0);
  const tabs: { id: View; label: string }[] = [
    { id: "order", label: "Order" },
    { id: "list", label: `Orders (${open.length}${ready ? `, ${ready} ready` : ""})` },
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border bg-card p-3">
        <h1 className="sr-only">Point of Sale</h1>
        <div className="flex items-center gap-2">
          <BrandMark className="size-12" />
          <p className="text-2xl leading-none font-bold" aria-hidden="true">
            <span className="text-brand">Ka</span>
            <span className="text-pos-action">Hapsay</span>
            <span className="block text-xs font-medium tracking-widest text-muted-foreground">
              POS SYSTEM
            </span>
          </p>
        </div>
        <div className="relative min-w-52 flex-1">
          <Search
            className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search dish name"
            className="h-11 bg-card pl-9 text-base"
            placeholder="Search dish name…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setView("order");
            }}
          />
        </div>
        <div className="ml-auto flex flex-col items-end gap-2">
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{formatDateTime(now)}</span> •{" "}
            {access.fullName}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <PrinterButton counter />
            {can("staff_meal.record") && <StaffMealButton branchId={branchId} />}
            {can("pos.manage") && <RestockSettings branchId={branchId} />}
            <Button className="h-11" onClick={() => show(crypto.randomUUID())}>
              <Plus aria-hidden="true" /> New order
            </Button>
          </div>
        </div>
      </div>
      {branches.length > 1 && (
        <div className="max-w-xs">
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
        </div>
      )}
      <div className="flex flex-wrap gap-1 border-b">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={cn(
              "h-11 border-b-4 border-transparent px-4 text-sm font-medium text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
              view === tab.id && "border-brand font-bold text-brand",
            )}
            aria-pressed={view === tab.id}
            onClick={() => setView(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {view !== "requests" && claims.data?.[0] && (
        <button
          type="button"
          className="flex min-h-11 w-full flex-wrap items-center gap-2 rounded-lg border-2 border-success bg-card px-4 py-2 text-left"
          onClick={() => setView("requests")}
        >
          <span className="rounded bg-success px-2 text-sm font-semibold text-white">FREE</span>
          <span className="font-medium">
            {claims.data[0].member} chose a free {claims.data[0].item}.
          </span>
          <span className="ml-auto font-semibold text-brand">Open</span>
        </button>
      )}

      <RestockList key={branchId} branchId={branchId} station="counter" />

      {/* Kept while another tab is open, so dishes not yet saved are not lost. */}
      <div hidden={view !== "order"}>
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
      {view === "list" &&
        (!orders.data?.length ? (
          <EmptyNote>
            {orders.error?.message ?? "No open orders, and nothing paid in the last week."}
          </EmptyNote>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {orders.data.map((order) => (
              <li key={order.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-muted"
                  onClick={() => show(order.id)}
                >
                  <span>
                    <span className="font-medium">{orderPlace(order)}</span>
                    <span className="block text-sm text-muted-foreground">
                      {order.reference}, {order.count} {order.count === 1 ? "dish" : "dishes"}
                      {order.unsent > 0 && `, ${order.unsent} not yet sent`}
                      {order.status === "open" && order.ready > 0 && `, ${order.ready} ready`}
                      {order.paidAt && `, paid ${formatDateTime(order.paidAt)}`}
                      {order.refund > 0 && `, to return ${pesoExact(order.refund)}`}
                    </span>
                  </span>
                  <span className="text-sm font-medium capitalize">{order.status}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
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
          <ClaimList claims={claims.data ?? []} orders={open} onAccepted={show} />
          {(requests.data?.length || !claims.data?.length) && (
            <RequestList requests={requests.data ?? []} onAccepted={show} />
          )}
        </div>
      )}
      {view === "shift" && can("pos.pay") && <ShiftPage key={branchId} branchId={branchId} />}
      {view === "manager" && can("pos.manage") && <ManagerPage branchId={branchId} />}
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

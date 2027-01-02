import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { PrinterButton } from "@/features/printing/printer-button";
import { RestockList, RestockSettings } from "@/features/restock/restock";
import { ConfirmDiscard } from "./confirm-discard";
import { ManagerPage } from "./manager-page";
import { OrderScreen } from "./order-screen";
import { RequestList } from "./floor";
import { TableMap } from "./table-map";
import {
  orderPlace,
  ordersQuery,
  overviewQuery,
  requestsQuery,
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
  const [startTable, setStartTable] = useState<string | undefined>(undefined);

  // Dishes picked but not saved would be lost by opening another order, so ask first.
  const [unsaved, setUnsaved] = useState(false);
  const [waitingFor, setWaitingFor] = useState<(() => void) | null>(null);
  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  const open = orders.data?.filter((order) => order.status === "open") ?? [];
  const ready = open.reduce((sum, order) => sum + order.ready, 0);
  const tabs: { id: View; label: string }[] = [
    { id: "order", label: "Order" },
    { id: "list", label: `Orders (${open.length}${ready ? `, ${ready} ready` : ""})` },
    ...(setup.data?.tableCount ? [{ id: "tables" as const, label: "Tables" }] : []),
    ...(requests.data?.length
      ? [{ id: "requests" as const, label: `Customer orders (${requests.data.length})` }]
      : []),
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
      <PageIntro title="Point of Sale">
        <PrinterButton counter />
        {can("pos.manage") && <RestockSettings branchId={branchId} />}
        <Button className="h-11" onClick={() => show(crypto.randomUUID())}>
          New order
        </Button>
      </PageIntro>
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
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <Button
            key={tab.id}
            variant={view === tab.id ? "default" : "outline"}
            className="h-11"
            aria-pressed={view === tab.id}
            onClick={() => setView(tab.id)}
          >
            {tab.label}
          </Button>
        ))}
      </div>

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
      {view === "requests" && <RequestList requests={requests.data ?? []} onAccepted={show} />}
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

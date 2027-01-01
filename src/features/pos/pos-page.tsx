import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { branchLabel } from "@/features/access/access";
import { useAccess } from "@/features/access/access-context";
import { ManagerPage } from "./manager-page";
import { OrderScreen } from "./order-screen";
import { ordersQuery, overviewQuery } from "./pos-service";

type View = "order" | "list" | "manager";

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

  if (!branchId) return <EmptyNote>You are not assigned to an active branch.</EmptyNote>;

  const open = orders.data?.filter((order) => order.status === "open") ?? [];
  const tabs: { id: View; label: string }[] = [
    { id: "order", label: "Order" },
    { id: "list", label: `Orders (${open.length})` },
    ...(can("pos.manage")
      ? [
          {
            id: "manager" as const,
            label: `Manager (${overview.data?.waiting.length ?? 0} waiting)`,
          },
        ]
      : []),
  ];

  function show(id: string) {
    setOrderId(id);
    setView("order");
  }

  return (
    <div className="space-y-4">
      <PageIntro title="Point of Sale">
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
            onChange={(next) => {
              setBranchId(next);
              setOrderId(crypto.randomUUID());
            }}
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

      {/* Kept while another tab is open, so dishes not yet saved are not lost. */}
      <div hidden={view !== "order"}>
        <OrderScreen key={orderId} id={orderId} branchId={branchId} />
      </div>
      {view === "list" &&
        (orders.error ? (
          <EmptyNote>{orders.error.message}</EmptyNote>
        ) : !orders.data?.length ? (
          <EmptyNote>No open orders, and nothing paid yet today.</EmptyNote>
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
                    <span className="font-medium">
                      {order.orderType === "dine_in" ? `Table ${order.tableNo}` : "Takeout"}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {order.reference}, {order.count} {order.count === 1 ? "dish" : "dishes"}
                      {order.unsent > 0 && `, ${order.unsent} not yet sent`}
                    </span>
                  </span>
                  <span className="text-sm font-medium capitalize">{order.status}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
      {view === "manager" && can("pos.manage") && <ManagerPage branchId={branchId} />}
    </div>
  );
}

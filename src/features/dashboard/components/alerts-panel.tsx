import { Link } from "@tanstack/react-router";
import { CircleAlert, Info, TriangleAlert, type LucideIcon } from "lucide-react";

import { Panel } from "@/components/shared/panel";
import { getModule } from "@/config/modules";
import { cn } from "@/lib/utils";
import type { AlertLevel, DashboardData } from "../types";

const levels: Record<AlertLevel, { icon: LucideIcon; label: string; className: string }> = {
  urgent: { icon: CircleAlert, label: "Urgent", className: "text-destructive" },
  warning: { icon: TriangleAlert, label: "Check", className: "text-warning" },
  info: { icon: Info, label: "To do", className: "text-muted-foreground" },
};

export function AlertsPanel({ data }: { data: DashboardData }) {
  const { alerts, branches } = data;
  return (
    <Panel title="Alerts" description="What needs attention now. Tap one to open its page.">
      {alerts.length === 0 && <p className="text-muted-foreground">No alerts for this branch.</p>}
      <ul className="-my-1 divide-y">
        {alerts.map((alert) => {
          const level = levels[alert.level];
          return (
            <li key={alert.id}>
              <Link
                to={getModule(alert.moduleId).to}
                className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-md px-1 py-2.5 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                <level.icon
                  className={cn("mt-0.5 size-5 shrink-0", level.className)}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{alert.kind}</span>
                    <span className={cn("shrink-0 text-sm font-semibold", level.className)}>
                      {level.label}
                    </span>
                  </span>
                  <span className="block text-sm">{alert.detail}</span>
                  <span className="block text-sm text-muted-foreground">
                    {branches.find((branch) => branch.id === alert.branchId)?.label},{" "}
                    {alert.when.toLowerCase()}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

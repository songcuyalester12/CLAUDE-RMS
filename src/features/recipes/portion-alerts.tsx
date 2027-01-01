import { TriangleAlert } from "lucide-react";

import type { PortionAlert } from "./recipes-service";
import { portionAlertText } from "./statuses";

/** Repeated or very large portion differences of the last 7 days. */
export function PortionAlerts({ alerts }: { alerts: readonly PortionAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <div className="flex items-start gap-3 rounded-lg border border-destructive bg-card p-4">
      <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
      <div>
        <p className="font-medium">Portions need attention</p>
        <ul className="mt-1 space-y-1 text-sm">
          {alerts.map((alert, index) => (
            <li key={`${alert.kind}-${alert.name}-${index}`}>{portionAlertText(alert)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

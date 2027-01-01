import { Panel } from "@/components/shared/panel";
import { formatRange } from "@/lib/dates";
import { count, peso } from "@/lib/format";
import type { DashboardData } from "../types";

export function BestSellers({ data }: { data: DashboardData }) {
  const { topItems, range } = data;
  const most = topItems[0]?.quantity ?? 0;
  return (
    <Panel title="Best-selling menu items" description={formatRange(range.from, range.to)}>
      <ol className="space-y-3">
        {topItems.map((item) => (
          <li key={item.name}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 font-medium">{item.name}</span>
              <span className="shrink-0 tabular-nums">
                {count(item.quantity)} sold{" "}
                <span className="ml-2 text-muted-foreground">{peso(item.sales)}</span>
              </span>
            </div>
            <div className="mt-1.5 h-2.5 rounded-sm bg-muted" aria-hidden="true">
              <div
                className="h-full rounded-sm bg-chart-1"
                style={{ width: `${most ? (item.quantity / most) * 100 : 0}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

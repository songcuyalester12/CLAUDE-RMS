import { Cell, Pie, PieChart } from "recharts";

import { Panel } from "@/components/shared/panel";
import { ChartContainer } from "@/components/ui/chart";
import { formatRange } from "@/lib/dates";
import { percent, peso } from "@/lib/format";
import { expenseCategories, type DashboardData } from "../types";

export function ExpenseBreakdown({ data }: { data: DashboardData }) {
  const { period, range } = data;
  const slices = expenseCategories.map((category, index) => ({
    ...category,
    amount: period.expenses[category.key],
    color: `var(--chart-${index + 1})`,
  }));

  return (
    <Panel title="Expense breakdown" description={formatRange(range.from, range.to)}>
      <div className="flex flex-1 flex-col items-center gap-5 sm:flex-row">
        <ChartContainer
          config={{}}
          className="aspect-square h-44 shrink-0"
          role="img"
          aria-label="Ring chart of expenses by type. The list beside it has the amounts."
        >
          <PieChart>
            <Pie
              data={slices}
              dataKey="amount"
              nameKey="label"
              innerRadius="60%"
              outerRadius="100%"
              startAngle={90}
              endAngle={-270}
              stroke="var(--card)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {slices.map((slice) => (
                <Cell key={slice.key} fill={slice.color} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        <ul className="w-full min-w-0 space-y-2.5 text-sm">
          {slices.map((slice) => (
            <li
              key={slice.key}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto_3rem] items-center gap-2"
            >
              <span
                className="size-3 rounded-sm"
                style={{ backgroundColor: slice.color }}
                aria-hidden="true"
              />
              <span>{slice.label}</span>
              <span className="font-medium tabular-nums">{peso(slice.amount)}</span>
              <span className="text-right text-muted-foreground tabular-nums">
                {percent(period.totalExpenses ? (slice.amount / period.totalExpenses) * 100 : 0, 0)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

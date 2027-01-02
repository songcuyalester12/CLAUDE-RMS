import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";

import { Panel } from "@/components/shared/panel";
import { ChartContainer } from "@/components/ui/chart";
import { formatRange } from "@/lib/dates";
import { percent } from "@/lib/format";
import type { DashboardData, TrendPoint } from "../types";
import { ChartTooltipBox } from "./chart-tooltip";

export function FoodCostChart({ data }: { data: DashboardData }) {
  const target = data.targetFoodCostPct;
  const { from, to } = data.trendRange;
  return (
    <Panel
      title="Actual versus target food cost"
      description={`Percentage of net revenue per ${data.trendUnit}, ${formatRange(from, to)}`}
    >
      <ChartContainer
        config={{}}
        className="aspect-auto h-52 w-full"
        role="img"
        aria-label={`Line chart of food cost against the ${percent(target, 0)} target`}
      >
        <LineChart data={data.trend} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis
            domain={[
              (min: number) => Math.floor(Math.min(min, target) - 2),
              (max: number) => Math.ceil(Math.max(max, target) + 2),
            ]}
            allowDecimals={false}
            tickFormatter={(value: number) => percent(value, 0)}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip
            isAnimationActive={false}
            content={({ payload }) => {
              const point = payload?.[0]?.payload as TrendPoint | undefined;
              return point && point.foodCostPct !== null ? (
                <ChartTooltipBox
                  title={point.period}
                  rows={[
                    { label: "Actual", value: percent(point.foodCostPct) },
                    { label: "Target", value: percent(target) },
                  ]}
                />
              ) : null;
            }}
          />
          <ReferenceLine y={target} stroke="var(--chart-2)" strokeDasharray="6 4" strokeWidth={2} />
          <Line
            dataKey="foodCostPct"
            stroke="var(--chart-1)"
            strokeWidth={2.5}
            // A day with sales on both sides draws a line; a lone day needs a dot to be seen.
            dot={{ r: 2.5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
      <div className="mt-3 flex gap-5 text-sm">
        <span className="flex items-center gap-2">
          <span className="w-5 border-t-[3px] border-chart-1" aria-hidden="true" />
          Actual
        </span>
        <span className="flex items-center gap-2">
          <span className="w-5 border-t-2 border-dashed border-chart-2" aria-hidden="true" />
          Target {percent(target, 0)}
        </span>
      </div>
    </Panel>
  );
}

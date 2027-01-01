import { Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from "recharts";

import { Panel } from "@/components/shared/panel";
import { ChartContainer } from "@/components/ui/chart";
import { formatRange } from "@/lib/dates";
import { peso, pesoShort } from "@/lib/format";
import type { DashboardData, MonthPoint, TrendPoint } from "../types";
import { ChartTooltipBox } from "./chart-tooltip";

const margin = { top: 8, right: 4, bottom: 0, left: 0 };

export function DailySalesChart({ data }: { data: DashboardData }) {
  const { from, to } = data.trendRange;
  const weekly = data.trendUnit === "week";
  return (
    <Panel
      title="Daily sales trend"
      description={`Gross sales per ${data.trendUnit}, ${formatRange(from, to)}`}
    >
      <ChartContainer
        config={{}}
        className="aspect-auto h-64 w-full"
        role="img"
        aria-label={`Bar chart of gross sales per ${data.trendUnit}`}
      >
        <BarChart data={data.trend} margin={margin}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} />
          <YAxis tickFormatter={pesoShort} tickLine={false} axisLine={false} width={48} />
          <Tooltip
            isAnimationActive={false}
            content={({ payload }) => {
              const point = payload?.[0]?.payload as TrendPoint | undefined;
              return point ? (
                <ChartTooltipBox
                  title={weekly ? `Week: ${point.period}` : point.period}
                  rows={[
                    { label: "Gross sales", value: peso(point.grossSales) },
                    { label: "Net sales", value: peso(point.netSales) },
                  ]}
                />
              ) : null;
            }}
          />
          <Bar
            dataKey="grossSales"
            fill="var(--chart-1)"
            radius={[3, 3, 0, 0]}
            maxBarSize={48}
            isAnimationActive={false}
          />
        </BarChart>
      </ChartContainer>
    </Panel>
  );
}

export function MonthlySalesChart({ data }: { data: DashboardData }) {
  return (
    <Panel
      title="Monthly sales trend"
      description="Gross sales, last 12 months. Orange is this month so far."
    >
      <ChartContainer
        config={{}}
        className="aspect-auto h-60 w-full"
        role="img"
        aria-label="Bar chart of gross sales for the last 12 months"
      >
        <BarChart data={data.months} margin={margin}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={4} />
          <YAxis tickFormatter={pesoShort} tickLine={false} axisLine={false} width={48} />
          <Tooltip
            isAnimationActive={false}
            content={({ payload }) => {
              const month = payload?.[0]?.payload as MonthPoint | undefined;
              return month ? (
                <ChartTooltipBox
                  title={month.isCurrent ? `${month.period}, so far` : month.period}
                  rows={[{ label: "Gross sales", value: peso(month.grossSales) }]}
                />
              ) : null;
            }}
          />
          <Bar dataKey="grossSales" radius={[3, 3, 0, 0]} maxBarSize={36} isAnimationActive={false}>
            {data.months.map((month) => (
              <Cell
                key={month.period}
                fill={month.isCurrent ? "var(--chart-1)" : "var(--chart-2)"}
              />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
    </Panel>
  );
}

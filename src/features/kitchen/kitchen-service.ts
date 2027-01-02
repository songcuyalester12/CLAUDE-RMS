/** The kitchen board. Every rule is enforced by the database. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/database";

// Under "pos", so a change made at the counter refreshes the kitchen too.
const root = ["pos", "kitchen"] as const;

const boardSchema = z.object({
  tickets: z.array(
    z.object({
      orderId: z.string(),
      reference: z.string(),
      orderType: z.enum(["dine_in", "takeout", "delivery"]),
      tableNo: z.string().nullable(),
      note: z.string().nullable().default(null),
      lines: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          station: z.enum(["food", "drinks"]),
          sentAt: z.string(),
          ready: z.boolean(),
          cancelled: z.boolean(),
          cancelAsked: z.boolean(),
          parts: z.array(z.string()),
          note: z.string().nullable(),
          forDish: z.string().nullable(),
        }),
      ),
    }),
  ),
  recent: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      reference: z.string(),
      tableNo: z.string().nullable(),
    }),
  ),
  today: z.object({
    count: z.number(),
    averageMinutes: z.number().nullable(),
    longestMinutes: z.number().nullable(),
  }),
});

const stationSchema = z.enum(["food", "drinks", "none"]);
export type CategoryStation = z.infer<typeof stationSchema>;
const stationsSchema = z.array(
  z.object({ id: z.string(), name: z.string(), station: stationSchema }),
);

export const boardQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "board", branchId],
    queryFn: async () => boardSchema.parse(await call("kitchen_board", { _branch_id: branchId })),
    refetchInterval: 5_000,
    // A tablet left on a shelf must keep asking even when it is not the window in front.
    refetchIntervalInBackground: true,
  });

export const stationsQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "stations", branchId],
    queryFn: async () =>
      stationsSchema.parse(await call("list_category_stations", { _branch_id: branchId })),
  });

export const setReady = (input: { branchId: string; lineIds: string[]; ready: boolean }) =>
  call("kitchen_set_ready", {
    _branch_id: input.branchId,
    _line_ids: input.lineIds,
    _ready: input.ready,
  });

export const setStation = (input: { categoryId: string; station: CategoryStation }) =>
  call("set_category_station", { _category_id: input.categoryId, _station: input.station });

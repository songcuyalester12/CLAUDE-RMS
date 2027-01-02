import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/database";
import { methods, nameWays, usualWays, type PayWay } from "./payments";

const schema = z.array(
  z.object({ method: z.enum(methods), label: z.string(), enabled: z.boolean() }),
);
const key = (branchId: string) => `rrms-pay-ways-${branchId}`;

/** The list last seen on this device, so the buttons are right without internet too. */
function kept(branchId: string): PayWay[] {
  try {
    const ways = schema.parse(JSON.parse(localStorage.getItem(key(branchId)) ?? "null"));
    nameWays(ways);
    return ways;
  } catch {
    return [...usualWays];
  }
}

export const payWaysQuery = (branchId: string) =>
  queryOptions({
    queryKey: ["pos", "pay-ways", branchId],
    queryFn: async () => {
      const ways = schema.parse(await call("pos_payment_methods", { _branch_id: branchId }));
      nameWays(ways);
      try {
        localStorage.setItem(key(branchId), JSON.stringify(ways));
      } catch {
        // Only a convenience for the next visit.
      }
      return ways;
    },
    retry: false,
  });

export function usePayWays(branchId: string): PayWay[] {
  const { data } = useQuery({ ...payWaysQuery(branchId), enabled: branchId !== "" });
  return data ?? kept(branchId);
}

export const savePayWays = (input: { branchId: string; ways: PayWay[] }) =>
  call("save_pos_payment_methods", { _branch_id: input.branchId, _methods: input.ways });

import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const batchSchema = z.object({
  vapid: z.object({ publicKey: z.string(), privateKey: z.string() }),
  promo: z.object({ title: z.string(), message: z.string() }),
  targets: z.array(
    z.object({ endpoint: z.string(), p256dh: z.string(), auth: z.string(), card: z.string() }),
  ),
});

/**
 * Sends one promo to the next few phones. The database calls run as the signed-in manager,
 * so only someone allowed to manage the loyalty card can send.
 */
export const sendPromoBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        branchId: z.uuid(),
        promoId: z.uuid(),
        after: z.string().max(600).nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { deliver } = await import("@/lib/web-push.server");
    const batch = await context.supabase.rpc("loyalty_send_batch", {
      _branch_id: data.branchId,
      _promo_id: data.promoId,
      // Null asks for the first batch.
      _after: data.after as string,
    });
    if (batch.error) return { problem: batch.error.message };
    const { vapid, promo, targets } = batchSchema.parse(batch.data);
    const origin = new URL(getRequest().url).origin.replace(/^http:/, "https:");
    const { sent, failed, gone } = await deliver({ vapid, promo, targets }, origin);

    // Few enough phones at a time for the free hosting plan's limits.
    const next = targets.length === 10 ? targets[targets.length - 1]!.endpoint : null;
    // When nothing at all got through, it stays unsent so it can be tried again.
    const nothingWorked = data.after === null && sent === 0 && failed > 0;
    const done = await context.supabase.rpc("loyalty_push_done", {
      _branch_id: data.branchId,
      _promo_id: data.promoId,
      _gone: gone,
      _finished: next === null && !nothingWorked,
    });
    if (done.error) return { problem: done.error.message };
    return { sent, failed, next };
  });

import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { call, refusal } from "@/lib/database";
import { sendPromoBatch } from "./push.functions";

const promoSchema = z.object({
  id: z.string(),
  title: z.string(),
  message: z.string(),
  photo: z.string().nullable(),
  endsOn: z.string(),
});
const adminSchema = z.object({
  hasKey: z.boolean(),
  programSaved: z.boolean(),
  phones: z.number(),
  promos: z.array(promoSchema.extend({ sent: z.boolean(), active: z.boolean() })),
});
export type PromoAdmin = z.infer<typeof adminSchema>;

const root = ["loyalty-promos"] as const;

export const cardPromosQuery = (card: string) =>
  queryOptions({
    queryKey: [...root, "card", card],
    queryFn: async () => z.array(promoSchema).parse(await call("loyalty_promos", { _card: card })),
  });
export const pushKeyQuery = (card: string) =>
  queryOptions({
    queryKey: [...root, "key", card],
    queryFn: async () =>
      z
        .string()
        .nullable()
        .parse(await call("loyalty_push_key", { _card: card })),
  });
export const promoAdminQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "admin", branchId],
    queryFn: async () =>
      adminSchema.parse(await call("loyalty_promo_admin", { _branch_id: branchId })),
  });

export const savePromo = (input: {
  branchId: string;
  id: string;
  title: string;
  message: string;
  photo: string | null;
  endsOn: string;
}) =>
  call("loyalty_save_promo", {
    _branch_id: input.branchId,
    _id: input.id,
    _title: input.title,
    _message: input.message,
    _photo: input.photo,
    _ends_on: input.endsOn,
  });
export const removePromo = (input: { branchId: string; id: string }) =>
  call("loyalty_remove_promo", { _branch_id: input.branchId, _id: input.id });

/** Makes the pair of keys that signs the alerts. The database keeps only the first one. */
export async function createPushKey(branchId: string) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const secret = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicKey = btoa(String.fromCharCode(...point))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  await call("loyalty_set_push_key", {
    _branch_id: branchId,
    _public: publicKey,
    _private: secret.d!,
  });
}

export async function sendPromo(input: { branchId: string; promoId: string }) {
  let after: string | null = null;
  let sent = 0;
  let failed = 0;
  do {
    const result: Awaited<ReturnType<typeof sendPromoBatch>> = await sendPromoBatch({
      data: { ...input, after },
    });
    if ("problem" in result) throw refusal(result.problem ?? "");
    sent += result.sent;
    failed += result.failed;
    after = result.next;
  } while (after !== null);
  return { sent, failed };
}

/** A phone photo is too big to keep as it is. */
export async function shrinkPhoto(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("This picture could not be opened. Choose a JPG or PNG.");
  });
  const scale = Math.min(1, 800 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const small = canvas.toDataURL("image/jpeg", 0.75);
  return small.length <= 400_000 ? small : canvas.toDataURL("image/jpeg", 0.45);
}

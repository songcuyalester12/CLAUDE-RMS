import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/database";

const cardSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  restaurant: z.string(),
  stamps: z.number(),
  needed: z.number(),
  minimum: z.coerce.number(),
  rewards: z.array(z.string()),
  promoOk: z.boolean(),
  // Defaults keep the card working until the database is updated.
  hasPin: z.boolean().default(true),
  rewardChoices: z.array(z.object({ sizeId: z.string(), name: z.string() })).default([]),
  claim: z.string().nullable().default(null),
});
export type Card = z.infer<typeof cardSchema>;

const infoSchema = cardSchema.pick({
  restaurant: true,
  needed: true,
  minimum: true,
  rewards: true,
});
const orderSchema = z.object({
  on: z.boolean(),
  member: cardSchema.nullable(),
  rewardUsed: z.boolean(),
  eligible: z.array(z.object({ lineId: z.string(), name: z.string(), price: z.coerce.number() })),
});
const adminSchema = z.object({
  joinToken: z.string().nullable(),
  minimum: z.coerce.number(),
  needed: z.number(),
  rewardSizeIds: z.array(z.string()),
  rewards: z.array(z.object({ sizeId: z.string(), name: z.string() })),
  members: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      mobile: z.string(),
      stamps: z.number(),
      joined: z.string(),
      promoOk: z.boolean(),
    }),
  ),
});
export type Admin = z.infer<typeof adminSchema>;

const root = ["loyalty"] as const;

export const joinInfoQuery = (token: string) =>
  queryOptions({
    queryKey: [...root, "join", token],
    queryFn: async () => infoSchema.parse(await call("loyalty_join_info", { _token: token })),
    retry: false,
  });
export const cardQuery = (card: string) =>
  queryOptions({
    queryKey: [...root, "card", card],
    queryFn: async () => cardSchema.parse(await call("loyalty_card", { _card: card })),
    retry: false,
    // The stamp appears while the customer is still at the counter.
    refetchInterval: 15_000,
  });
export const orderLoyaltyQuery = (orderId: string) =>
  queryOptions({
    queryKey: [...root, "order", orderId],
    queryFn: async () => orderSchema.parse(await call("loyalty_order", { _order_id: orderId })),
  });
export const loyaltyAdminQuery = (branchId: string) =>
  queryOptions({
    queryKey: [...root, "admin", branchId],
    queryFn: async () => adminSchema.parse(await call("loyalty_admin", { _branch_id: branchId })),
  });

export const joinCard = (input: {
  token: string;
  card: string;
  name: string;
  mobile: string;
  consent: boolean;
  promo: boolean;
  pin: string;
}) =>
  call("loyalty_join", {
    _token: input.token,
    _card: input.card,
    _name: input.name,
    _mobile: input.mobile,
    _consent: input.consent,
    _promo: input.promo,
    _pin: input.pin,
  });
export const claimReward = (input: { card: string; sizeId: string }) =>
  call("loyalty_claim", { _card: input.card, _size_id: input.sizeId });
export const cancelClaim = (card: string) => call("loyalty_claim_cancel", { _card: card });
export const leaveCard = (card: string) => call("loyalty_leave", { _card: card });

export async function findCard(input: { branchId: string; text: string }) {
  const found = await call("loyalty_find", { _branch_id: input.branchId, _text: input.text });
  return found === null ? null : cardSchema.parse(found);
}
export const attachCard = (input: { orderId: string; memberId: string | null }) =>
  call("loyalty_attach", { _order_id: input.orderId, _member_id: input.memberId });
export const redeemReward = (input: { orderId: string; memberId: string; lineId: string }) =>
  call("loyalty_redeem", {
    _order_id: input.orderId,
    _member_id: input.memberId,
    _line_id: input.lineId,
  });

export const saveProgram = (input: {
  branchId: string;
  on: boolean;
  minimum: number;
  needed: number;
  rewardSizeIds: string[];
}) =>
  call("loyalty_save", {
    _branch_id: input.branchId,
    _on: input.on,
    _minimum: input.minimum,
    _needed: input.needed,
    _reward_size_ids: input.rewardSizeIds,
  });
export const reissueCard = async (input: { branchId: string; memberId: string }) =>
  z
    .string()
    .parse(
      await call("loyalty_reissue", { _branch_id: input.branchId, _member_id: input.memberId }),
    );
export const removeMember = (input: { branchId: string; memberId: string }) =>
  call("loyalty_remove", { _branch_id: input.branchId, _member_id: input.memberId });

const loginSchema = z.object({
  card: z.string().optional(),
  error: z.enum(["pin_wrong", "pin_locked", "pin_blocked"]).optional(),
});
const loginProblem = {
  pin_wrong: "The mobile number or PIN is not right. No PIN yet? Ask at the counter.",
  pin_locked: "Too many wrong tries. Try again after 15 minutes.",
  pin_blocked: "This card is locked. Please ask at the counter.",
};

/** The card's address, for a customer who has one already. */
export async function logIn(input: {
  token: string;
  mobile: string;
  pin: string;
}): Promise<string> {
  const result = loginSchema.parse(
    await call("loyalty_login", { _token: input.token, _mobile: input.mobile, _pin: input.pin }),
  );
  if (result.card) return result.card;
  throw new Error(loginProblem[result.error ?? "pin_wrong"]);
}

export const setPin = (input: { card: string; pin: string }) =>
  call("loyalty_set_pin", { _card: input.card, _pin: input.pin });

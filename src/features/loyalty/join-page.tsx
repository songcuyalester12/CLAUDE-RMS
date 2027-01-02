/** Where a customer joins, from the store's QR code. No login. */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { PoweredBy } from "@/components/layout/brand-mark";
import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { pesoExact } from "@/lib/format";
import { FollowButton } from "./facebook";
import { joinCard, joinInfoQuery } from "./loyalty-service";
import { rememberCard, rememberedCard } from "./remembered-card";

export function JoinPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const info = useQuery(joinInfoQuery(token));
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [consent, setConsent] = useState(false);
  const [promo, setPromo] = useState(false);
  const [card] = useState(() => crypto.randomUUID());
  const join = useMutation({ mutationFn: joinCard });
  const open = (value: string) =>
    void navigate({ to: "/card/$card", params: { card: value }, replace: true });

  // A phone that already has a card goes straight to it.
  useEffect(() => {
    const saved = rememberedCard();
    if (saved) void navigate({ to: "/card/$card", params: { card: saved }, replace: true });
  }, [navigate]);

  if (!info.data) {
    return (
      <main className="mx-auto max-w-md p-4">
        <p className="text-muted-foreground">{info.error?.message ?? "Loading…"}</p>
      </main>
    );
  }
  const { restaurant, needed, minimum, rewards } = info.data;
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-2xl font-semibold">{restaurant} loyalty card</h1>
      <p>
        Get 1 stamp for each order of {pesoExact(minimum)} or more. Collect {needed} stamps and get
        one of these free: {rewards.join(", ")}.
      </p>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          join
            .mutateAsync({ token, card, name, mobile, consent, promo })
            .then(() => {
              rememberCard(card);
              open(card);
            })
            // Shown under the form.
            .catch(() => undefined);
        }}
      >
        <FormField
          label="Your name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <FormField
          label="Mobile number"
          type="tel"
          autoComplete="tel"
          placeholder="09XX XXX XXXX"
          required
          value={mobile}
          onChange={(event) => setMobile(event.target.value)}
        />
        <label className="flex gap-3">
          <Checkbox
            className="mt-1"
            required
            checked={consent}
            onCheckedChange={(value) => setConsent(value === true)}
          />
          <span>
            I agree that {restaurant} keeps my name, mobile number and stamps for this loyalty card.
            I can delete my card at any time.
          </span>
        </label>
        <label className="flex gap-3">
          <Checkbox
            className="mt-1"
            checked={promo}
            onCheckedChange={(value) => setPromo(value === true)}
          />
          <span>Tell me about promos (optional).</span>
        </label>
        <FormError message={join.error?.message ?? null} />
        <Button type="submit" className="h-12 w-full" disabled={join.isPending || !consent}>
          Get my card
        </Button>
      </form>
      <FollowButton token={token} />
      <PoweredBy />
    </main>
  );
}

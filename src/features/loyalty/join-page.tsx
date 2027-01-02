/** Where a customer joins, from the store's QR code, or logs in to the card they have. */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { PoweredBy } from "@/components/layout/brand-mark";
import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { pesoExact } from "@/lib/format";
import { FollowButton } from "./facebook";
import { joinCard, joinInfoQuery, logIn } from "./loyalty-service";
import { PinField } from "./pin-field";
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
  const enter = useMutation({ mutationFn: logIn });
  const [pin, setPin] = useState("");
  const [returning, setReturning] = useState(false);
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
      {!returning && (
        <p>
          Get 1 stamp for each order of {pesoExact(minimum)} or more. Collect {needed} stamps and
          get one of these free: {rewards.join(", ")}.
        </p>
      )}
      {returning ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            enter
              .mutateAsync({ token, mobile, pin })
              .then((found) => {
                rememberCard(found);
                open(found);
              })
              // Shown under the form.
              .catch(() => undefined);
          }}
        >
          <FormField
            label="Mobile number"
            type="tel"
            autoComplete="tel"
            placeholder="09XX XXX XXXX"
            required
            value={mobile}
            onChange={(event) => setMobile(event.target.value)}
          />
          <PinField label="Your 4-digit PIN" value={pin} onChange={setPin} />
          <FormError message={enter.error?.message ?? null} />
          <Button type="submit" className="h-12 w-full" disabled={enter.isPending}>
            Open my card
          </Button>
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            join
              .mutateAsync({ token, card, name, mobile, consent, promo, pin })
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
          <PinField label="Create a 4-digit PIN" value={pin} onChange={setPin} fresh />
          <label className="flex gap-3">
            <Checkbox
              className="mt-1"
              required
              checked={consent}
              onCheckedChange={(value) => setConsent(value === true)}
            />
            <span>
              I agree that {restaurant} keeps my name, mobile number and stamps for this loyalty
              card. I can delete my card at any time.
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
      )}
      <Button
        variant="outline"
        className="h-12 w-full"
        onClick={() => {
          setReturning(!returning);
          setPin("");
          join.reset();
          enter.reset();
        }}
      >
        {returning ? "I am new. Make a card" : "I already have a card"}
      </Button>
      <FollowButton token={token} />
      <PoweredBy />
    </main>
  );
}

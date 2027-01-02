/** The customer's own card. Whoever has the address has the card, like a paper one. */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { PoweredBy } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";
import { pesoExact } from "@/lib/format";
import { cardQuery, leaveCard } from "./loyalty-service";
import { CardPin } from "./card-pin";
import { CardReward } from "./card-reward";
import { CardAlerts, CardPromos } from "./card-promos";
import { FollowButton } from "./facebook";
import { QrCode } from "./qr-code";
import { rememberCard } from "./remembered-card";
import { Stamps } from "./stamps";

export function CardPage({ card }: { card: string }) {
  const query = useQuery(cardQuery(card));
  const leave = useMutation({ mutationFn: leaveCard });
  const [asking, setAsking] = useState(false);
  const found = Boolean(query.data);

  useEffect(() => {
    if (found) rememberCard(card);
  }, [found, card]);

  if (leave.isSuccess) {
    return (
      <main className="mx-auto max-w-md p-4">
        <p>Your card is deleted. Thank you.</p>
      </main>
    );
  }
  if (!query.data) {
    return (
      <main className="mx-auto max-w-md p-4">
        <p className="text-muted-foreground">{query.error?.message ?? "Loading…"}</p>
      </main>
    );
  }
  const data = query.data;
  const left = data.needed - data.stamps;
  return (
    <main className="mx-auto max-w-md space-y-5 p-4">
      <header>
        <p className="text-muted-foreground">{data.restaurant}</p>
        <h1 className="text-2xl font-semibold">Hi, {data.name}!</h1>
      </header>
      <section className="space-y-3 rounded-lg border bg-card p-4">
        <Stamps stamps={data.stamps} needed={data.needed} />
        <p className="text-center font-semibold">
          {left > 0 ? `${left} more to get a free item` : "Your card is full!"}
        </p>
        {data.claim || (left <= 0 && data.rewardChoices.length > 0) ? (
          <CardReward card={card} data={data} onChange={() => query.refetch()} />
        ) : (
          <div className="text-center">
            <p className="text-sm font-medium">Choose one:</p>
            <ul>
              {data.rewards.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-center text-sm text-muted-foreground">
          1 stamp for each order of {pesoExact(data.minimum)} or more.
        </p>
      </section>
      <section className="space-y-2 rounded-lg border bg-card p-4 text-center">
        <QrCode value={data.code} label="Your card code" />
        <p className="text-sm text-muted-foreground">
          Show this to the cashier, or tell them your mobile number.
        </p>
      </section>
      <CardPin card={card} hasPin={data.hasPin} />
      <CardAlerts card={card} />
      <CardPromos card={card} />
      <FollowButton token={card} />
      <section className="rounded-lg border p-4 text-sm">
        <p className="font-medium">Keep your card on your phone</p>
        <p>Android (Chrome): tap the three dots, then “Add to Home screen”.</p>
        <p>iPhone (Safari): tap Share, then “Add to Home Screen”.</p>
      </section>
      {asking ? (
        <div className="space-y-2">
          <p>Delete your card? Your stamps will be lost.</p>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              className="h-11"
              disabled={leave.isPending}
              onClick={() => {
                leave.mutate(card);
                rememberCard(null);
              }}
            >
              Delete my card
            </Button>
            <Button variant="outline" className="h-11" onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </div>
          {leave.error && <p className="text-destructive">{leave.error.message}</p>}
        </div>
      ) : (
        <Button variant="link" className="h-11 px-0" onClick={() => setAsking(true)}>
          Delete my card
        </Button>
      )}
      <PoweredBy />
    </main>
  );
}

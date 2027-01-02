/** Promos and phone alerts on the customer's card. */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { call } from "@/lib/database";
import { formatRange } from "@/lib/dates";
import { cardPromosQuery, pushKeyQuery } from "./promo-service";

export function CardPromos({ card }: { card: string }) {
  const promos = useQuery(cardPromosQuery(card));
  if (!promos.data?.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Promos</h2>
      {promos.data.map((promo) => (
        <article key={promo.id} className="overflow-hidden rounded-lg border bg-card">
          {promo.photo && <img src={promo.photo} alt="" className="w-full" />}
          <div className="space-y-1 p-4">
            <h3 className="break-words font-semibold">{promo.title}</h3>
            <p className="whitespace-pre-line break-words">{promo.message}</p>
            <p className="text-sm text-muted-foreground">
              Until {formatRange(promo.endsOn, promo.endsOn)}
            </p>
          </div>
        </article>
      ))}
    </section>
  );
}

const supported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** iPhone only allows alerts for a page that was added to the home screen. */
const needsHomeScreen = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !window.matchMedia("(display-mode: standalone)").matches;

const worker = async () => {
  await navigator.serviceWorker.register("/push-sw.js");
  return navigator.serviceWorker.ready;
};

async function save(card: string, subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  await call("loyalty_subscribe", {
    _card: card,
    _endpoint: endpoint!,
    _p256dh: keys!["p256dh"]!,
    _auth: keys!["auth"]!,
  });
}

export function CardAlerts({ card }: { card: string }) {
  const key = useQuery(pushKeyQuery(card));
  const [on, setOn] = useState(false);

  // A phone that already allowed alerts is saved again, for example after a new card.
  useEffect(() => {
    if (!supported() || Notification.permission !== "granted") return;
    void worker()
      .then(async (registration) => {
        const existing = await registration.pushManager.getSubscription();
        if (!existing) return;
        await save(card, existing);
        setOn(true);
      })
      .catch(() => undefined);
  }, [card]);

  const turnOn = useMutation({
    mutationFn: async (publicKey: string) => {
      if ((await Notification.requestPermission()) !== "granted") {
        throw new Error("Alerts are blocked. Allow notifications in your browser settings.");
      }
      const registration = await worker();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKey,
      });
      await save(card, subscription);
    },
    onSuccess: () => setOn(true),
  });
  const turnOff = useMutation({
    mutationFn: async () => {
      const registration = await worker();
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) return;
      await call("loyalty_unsubscribe", { _card: card, _endpoint: subscription.endpoint });
      await subscription.unsubscribe();
    },
    onSuccess: () => setOn(false),
  });

  if (!key.data) return null;
  const publicKey = key.data;
  if (needsHomeScreen()) {
    return (
      <p className="rounded-lg border p-4 text-sm">
        To get promo alerts on iPhone: tap Share, then “Add to Home Screen”, and open the card from
        there.
      </p>
    );
  }
  if (!supported()) return null;
  const problem = turnOn.error?.message ?? turnOff.error?.message;
  return (
    <section className="space-y-2 rounded-lg border p-4">
      {on ? (
        <>
          <p>Promo alerts are on.</p>
          <Button
            variant="outline"
            className="h-11"
            disabled={turnOff.isPending}
            onClick={() => turnOff.mutate()}
          >
            Turn off alerts
          </Button>
        </>
      ) : (
        <>
          <p>Want to know about our promos?</p>
          <Button
            className="h-11 w-full"
            disabled={turnOn.isPending}
            onClick={() => turnOn.mutate(publicKey)}
          >
            Turn on promo alerts
          </Button>
        </>
      )}
      {problem && <p className="text-sm text-destructive">{problem}</p>}
    </section>
  );
}

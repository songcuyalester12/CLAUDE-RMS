/** Where the manager writes promos and sends their alerts. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRecordAction } from "@/lib/database";
import { addDays, formatRange, manilaToday } from "@/lib/dates";
import {
  createPushKey,
  promoAdminQuery,
  removePromo,
  savePromo,
  sendPromo,
  shrinkPhoto,
  type PromoAdmin,
} from "./promo-service";

export function Promos({ branchId }: { branchId: string }) {
  const admin = useQuery(promoAdminQuery(branchId));
  const client = useQueryClient();
  const needsKey = Boolean(admin.data?.programSaved && !admin.data.hasKey);

  useEffect(() => {
    if (!needsKey) return;
    void createPushKey(branchId)
      .then(() => client.invalidateQueries({ queryKey: ["loyalty-promos"] }))
      .catch((error: Error) => toast.error(error.message));
  }, [needsKey, branchId, client]);

  return (
    <Panel
      title="Promos"
      description="Shown on customers' cards until the end date. You can send one alert for each."
    >
      <div className="space-y-4">
        <FormDialog title="New promo" trigger={<Button className="h-11">New promo</Button>}>
          {(close) => <PromoForm branchId={branchId} close={close} />}
        </FormDialog>
        {!admin.data ? (
          <p className="text-muted-foreground">{admin.error?.message ?? "Loading…"}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Phones with alerts turned on: {admin.data.phones}
            </p>
            <ul className="divide-y">
              {admin.data.promos.map((promo) => (
                <Row key={promo.id} branchId={branchId} promo={promo} phones={admin.data.phones} />
              ))}
            </ul>
          </>
        )}
      </div>
    </Panel>
  );
}

function Row({
  branchId,
  promo,
  phones,
}: {
  branchId: string;
  promo: PromoAdmin["promos"][number];
  phones: number;
}) {
  const send = useRecordAction(sendPromo);
  const remove = useRecordAction(removePromo);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="break-words font-medium">{promo.title}</p>
        <p className="break-words text-sm">{promo.message}</p>
        <p className="text-sm text-muted-foreground">
          {promo.active ? "Until" : "Ended"} {formatRange(promo.endsOn, promo.endsOn)}
          {promo.sent && ", alert sent"}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {promo.active && !promo.sent && (
          <Button
            variant="outline"
            className="h-11 bg-card"
            disabled={send.isPending || phones === 0}
            onClick={() =>
              void send
                .mutateAsync({ branchId, promoId: promo.id })
                .then(({ sent, failed }) =>
                  failed
                    ? toast.error(`Sent to ${sent}. ${failed} did not go through.`)
                    : toast.success(`Sent to ${sent} ${sent === 1 ? "phone" : "phones"}.`),
                )
                .catch((error: Error) => toast.error(error.message))
            }
          >
            {send.isPending ? "Sending…" : "Send alert"}
          </Button>
        )}
        <FormDialog
          title={`Remove ${promo.title}?`}
          trigger={
            <Button variant="ghost" className="h-11 text-destructive">
              Remove
            </Button>
          }
        >
          {(close) => (
            <div className="space-y-3">
              <p>It disappears from customers' cards. Alerts already sent cannot be taken back.</p>
              <Button
                variant="destructive"
                className="h-11 w-full"
                disabled={remove.isPending}
                onClick={() =>
                  void remove
                    .mutateAsync({ branchId, id: promo.id })
                    .then(close)
                    .catch((error: Error) => toast.error(error.message))
                }
              >
                Remove promo
              </Button>
            </div>
          )}
        </FormDialog>
      </div>
    </li>
  );
}

function PromoForm({ branchId, close }: { branchId: string; close: () => void }) {
  const save = useRecordAction(savePromo);
  const [id] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [endsOn, setEndsOn] = useState(() => addDays(manilaToday(), 7));
  const [photo, setPhoto] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        save
          .mutateAsync({ branchId, id, title, message, photo, endsOn })
          .then(() => {
            toast.success("Promo saved. Press Send alert when you are ready.");
            close();
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <FormField
        label="Title"
        required
        minLength={3}
        maxLength={60}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <div className="space-y-1.5">
        <Label htmlFor="promo-message">Message</Label>
        <Textarea
          id="promo-message"
          className="bg-card text-base"
          required
          minLength={3}
          maxLength={200}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
      </div>
      <FormField
        label="Photo (optional)"
        type="file"
        accept="image/*"
        onChange={(event) => {
          const file = event.target.files?.[0];
          setProblem(null);
          if (!file) return setPhoto(null);
          void shrinkPhoto(file)
            .then(setPhoto)
            .catch((error: Error) => setProblem(error.message));
        }}
      />
      {photo && <img src={photo} alt="The promo" className="w-full rounded-md" />}
      <FormField
        label="Ends on"
        type="date"
        required
        min={manilaToday()}
        value={endsOn}
        onChange={(event) => setEndsOn(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        Save promo
      </Button>
    </form>
  );
}

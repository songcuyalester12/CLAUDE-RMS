import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { pesoExact } from "@/lib/format";
import { MoneyCounter } from "./money-counter";
import { useOutbox } from "./outbox";
import { addCashOut, closeShift, openShift, shiftQuery } from "./pos-service";
import { shortOrOver, type Shift } from "./report";

/** The cash drawer: open it with the starting cash, record cash taken out, count it at the end. */
export function ShiftPage({ branchId }: { branchId: string }) {
  const shift = useQuery(shiftQuery(branchId));
  if (shift.data === undefined) {
    return <EmptyNote>{shift.error?.message ?? "Loading…"}</EmptyNote>;
  }
  return (
    <div className="max-w-xl space-y-4">
      {shift.data === null ? (
        <OpenShift branchId={branchId} />
      ) : (
        <OpenedShift key={shift.data.id} shift={shift.data} branchId={branchId} />
      )}
    </div>
  );
}

/** One try at a form: stops the page reload and shows why it was refused. */
function useSubmit() {
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (action: () => Promise<unknown>) => (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    action().catch((error: Error) => setProblem(error.message));
  };
  return { problem, submit };
}

const money = { type: "number", inputMode: "decimal", step: 0.01, min: 0, required: true } as const;

function OpenShift({ branchId }: { branchId: string }) {
  const save = useRecordAction(openShift);
  const [id] = useState(() => crypto.randomUUID());
  const [opening, setOpening] = useState("");
  const { problem, submit } = useSubmit();
  return (
    <Panel
      title="Open a shift"
      description="Count the cash in the drawer before you start selling."
    >
      <form
        className="space-y-3"
        onSubmit={submit(async () => {
          await save.mutateAsync({ id, branchId, opening: Number(opening) });
          toast.success("Shift opened.");
        })}
      >
        <FormField
          label="Starting cash (₱)"
          {...money}
          value={opening}
          onChange={(event) => setOpening(event.target.value)}
        />
        <FormError message={problem} />
        <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
          Open shift
        </Button>
      </form>
    </Panel>
  );
}

function OpenedShift({ shift, branchId }: { shift: Shift; branchId: string }) {
  return (
    <>
      <Panel
        title="This shift"
        description={`Opened by ${shift.openedBy ?? "staff"}, ${formatDateTime(shift.openedAt)}`}
      >
        <dl className="space-y-1 tabular-nums">
          {[
            ["Starting cash", shift.openingCash],
            ["Cash sales", shift.cashSales],
            ["Cash refunds", -shift.refunds],
            ["Cash taken out", -shift.cashOut],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{pesoExact(value as number)}</dd>
            </div>
          ))}
          <div className="flex justify-between border-t pt-2 text-lg font-semibold">
            <dt>Should be in the drawer</dt>
            <dd>{pesoExact(shift.expected)}</dd>
          </div>
        </dl>
      </Panel>
      <CashOut shift={shift} />
      <CloseShift shift={shift} branchId={branchId} />
    </>
  );
}

function CashOut({ shift }: { shift: Shift }) {
  const save = useRecordAction(addCashOut);
  // A new id after each one, so that a tap sent twice takes the cash out once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const { problem, submit } = useSubmit();
  return (
    <Panel title="Cash out" description="Cash taken from the drawer to buy something.">
      <form
        className="space-y-3"
        onSubmit={submit(async () => {
          await save.mutateAsync({ id, shiftId: shift.id, amount: Number(amount), reason });
          setId(crypto.randomUUID());
          setAmount("");
          setReason("");
          toast.success("Cash out recorded.");
        })}
      >
        <FormField
          label="Amount (₱)"
          {...money}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <FormField
          label="What for?"
          required
          maxLength={120}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <FormError message={problem} />
        <Button
          type="submit"
          variant="outline"
          className="h-11 w-full bg-card"
          disabled={save.isPending}
        >
          Record cash out
        </Button>
      </form>
      {shift.outs.length > 0 && (
        <ul className="mt-4 divide-y">
          {shift.outs.map((out) => (
            <li key={out.id} className="flex justify-between gap-3 py-2">
              <span className="min-w-0">{out.reason}</span>
              <span className="tabular-nums">{pesoExact(out.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function CloseShift({ shift, branchId }: { shift: Shift; branchId: string }) {
  const save = useRecordAction(closeShift);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const { problem, submit } = useSubmit();
  // Their cash is already in the drawer but not yet in the expected total.
  const waiting = useOutbox().sales.filter((sale) => sale.branchId === branchId).length;
  const difference =
    counted === "" ? null : Math.round((Number(counted) - shift.expected) * 100) / 100;
  return (
    <Panel title="Close shift" description="Count all the cash in the drawer.">
      <form
        className="space-y-3"
        onSubmit={submit(async () => {
          await save.mutateAsync({
            id: shift.id,
            counted: Number(counted),
            seenExpected: shift.expected,
            note,
          });
          toast.success("Shift closed.");
        })}
      >
        <MoneyCounter
          title="Shift closing, with starting cash"
          expected={shift.expected}
          onTotal={(total) => setCounted(String(total))}
        />
        <FormField
          label="Cash counted (₱)"
          {...money}
          value={counted}
          onChange={(event) => setCounted(event.target.value)}
        />
        {difference !== null && (
          <p className={difference === 0 ? "font-medium" : "font-medium text-destructive"}>
            {shortOrOver(difference)}
          </p>
        )}
        {difference !== null && difference !== 0 && (
          <FormField
            label="Why does it not match?"
            required
            maxLength={200}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
        <FormError message={problem} />
        {waiting > 0 && (
          <p className="text-sm font-medium text-warning">
            Offline sales still waiting to upload: {waiting}. Upload them before closing the shift.
          </p>
        )}
        <Button type="submit" className="h-11 w-full" disabled={save.isPending || waiting > 0}>
          Close shift
        </Button>
      </form>
    </Panel>
  );
}

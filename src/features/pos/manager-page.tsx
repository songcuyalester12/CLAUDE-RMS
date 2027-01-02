import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { ReasonDialog } from "@/components/shared/decision-buttons";
import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/dates";
import { exactQuantity, pesoExact } from "@/lib/format";
import { StaffMealPanel } from "@/features/staff-meal/staff-meal-panel";
import { DayCheckPanel } from "./day-check";
import { DailyReportPanel } from "./daily-report";
import { SalesDownload } from "./sales-download";
import { StaleNote } from "./stale-note";
import { FloorSettings } from "./floor";
import { tableLabel } from "./table-label";
import {
  checkWarning,
  overviewQuery,
  reviewCancel,
  setServiceCharge,
  type Overview,
} from "./pos-service";
import { usePayWays } from "./pay-ways";

function ServiceCharge({ branchId, current }: { branchId: string; current: number }) {
  const save = useRecordAction(setServiceCharge);
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Panel title="Service charge" description="Added to dine-in bills. 0 means none.">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem(null);
          save
            .mutateAsync({ branchId, pct: Number(typed ?? current) })
            .then(() => {
              setTyped(null);
              toast.success("Service charge saved.");
            })
            .catch((error: Error) => setProblem(error.message));
        }}
      >
        <FormField
          label="Percent"
          type="number"
          inputMode="decimal"
          step={0.5}
          min={0}
          max={30}
          required
          value={typed ?? String(current)}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Button type="submit" className="h-11" disabled={save.isPending || typed === null}>
          Save
        </Button>
      </form>
      <FormError message={problem} />
    </Panel>
  );
}

const sections = [
  { id: "today", label: "Today", hint: "Approvals, warnings, cash check" },
  { id: "reports", label: "Reports", hint: "Daily report, download sales" },
  { id: "meals", label: "Staff meals", hint: "Cost and daily limit" },
  { id: "settings", label: "Settings", hint: "Tables, service charge, QR order" },
] as const;
type Section = (typeof sections)[number]["id"];

/** What needs the manager today, then reports, staff meals and settings, one group at a time. */
export function ManagerPage({ branchId }: { branchId: string }) {
  usePayWays(branchId);
  const overview = useQuery(overviewQuery(branchId));
  const check = useRecordAction(checkWarning);
  const [section, setSection] = useState<Section>("today");

  if (!overview.data) return <EmptyNote>{overview.error?.message ?? "Loading…"}</EmptyNote>;
  const { waiting, warnings } = overview.data;

  return (
    <div className="space-y-4">
      {overview.error && <StaleNote />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {sections.map(({ id, label, hint }) => (
          <button
            key={id}
            type="button"
            aria-pressed={section === id}
            onClick={() => setSection(id)}
            className={cn(
              "rounded-xl border bg-card p-4 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
              section === id && "border-pos-action bg-pos-action text-white",
            )}
          >
            <span className="flex flex-wrap items-center justify-between gap-2 text-lg font-bold">
              {label}
              {id === "today" && waiting.length > 0 && (
                <span className="rounded-full border bg-card px-2 text-sm text-foreground">
                  {waiting.length} waiting
                </span>
              )}
            </span>
            <span className={cn("block text-sm", section !== id && "text-muted-foreground")}>
              {hint}
            </span>
          </button>
        ))}
      </div>

      {/* Hidden, not removed, so a half-typed cash count is still there on coming back. */}
      <div hidden={section !== "today"}>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Panel title="Cancellations and refunds waiting">
              {waiting.length === 0 && <p className="text-muted-foreground">Nothing is waiting.</p>}
              <ul className="divide-y">
                {waiting.map((request) => (
                  <Request key={request.id} request={request} />
                ))}
              </ul>
            </Panel>

            <Panel
              title="Stock warnings"
              description="Check these against what is really on the shelf."
            >
              {warnings.length === 0 && <p className="text-muted-foreground">No warnings.</p>}
              <ul className="divide-y">
                {warnings.map((warning) => (
                  <li key={warning.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">{describe(warning)}</p>
                      <p className="text-sm text-muted-foreground">
                        {warning.reference}, {warning.item}, {formatDateTime(warning.at)}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      className="h-11 bg-card"
                      disabled={check.isPending}
                      onClick={() =>
                        void check
                          .mutateAsync(warning.id)
                          .catch((error: Error) => toast.error(error.message))
                      }
                    >
                      Checked
                    </Button>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          <DayCheckPanel branchId={branchId} />
        </div>
      </div>
      <div hidden={section !== "reports"} className="space-y-4">
        <DailyReportPanel branchId={branchId} />
        <SalesDownload branchId={branchId} />
      </div>
      <div hidden={section !== "meals"}>
        <StaffMealPanel branchId={branchId} />
      </div>
      <div hidden={section !== "settings"} className="space-y-4">
        <ServiceCharge branchId={branchId} current={overview.data.serviceChargePct} />
        <FloorSettings branchId={branchId} />
      </div>
    </div>
  );
}

function describe(warning: Overview["warnings"][number]): string {
  const amount =
    warning.quantity !== null && warning.unit ? exactQuantity(warning.quantity, warning.unit) : "";
  if (warning.kind === "offline_price") {
    return "Sold without internet at a price that is not today's price. Check it.";
  }
  if (warning.kind === "no_recipe") return "Sold without a recipe, so no stock was taken.";
  if (warning.kind === "shortage") return `${warning.ingredient} was short by ${amount}.`;
  if (warning.kind === "inactive") {
    return `${warning.ingredient} is deactivated, so ${amount} was not taken from stock.`;
  }
  return `${amount} of ${warning.ingredient} could not be put back in stock.`;
}

function Request({ request }: { request: Overview["waiting"][number] }) {
  const { access } = useAccess();
  const review = useRecordAction(reviewCancel);
  const ownRequest = request.mine && access.role !== "owner";

  function approve(prepared: boolean, close: () => void) {
    review
      .mutateAsync({ id: request.id, approve: true, prepared, note: "" })
      .then(() => {
        toast.success("The cancellation was approved.");
        close();
      })
      .catch((error: Error) => toast.error(error.message));
  }

  return (
    <li className="flex flex-col gap-3 py-3 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0">
        <p className="font-medium">{request.items.join(", ")}</p>
        <p className="text-sm">{request.reason}</p>
        <p className="text-sm text-muted-foreground">
          {request.reference}
          {request.tableNo && `, ${tableLabel(request.tableNo)}`}
          {request.paid && ", already paid"}. {request.requestedBy},{" "}
          {formatDateTime(request.requestedAt)}
        </p>
      </div>
      {ownRequest ? (
        <p className="text-sm text-muted-foreground">Another manager has to decide.</p>
      ) : (
        <div className="flex shrink-0 gap-2">
          <FormDialog
            title="Was the food already prepared?"
            description="If not, its ingredients go back into stock."
            trigger={<Button className="h-11">Approve</Button>}
          >
            {(close) => (
              <div className="grid gap-2">
                <Button
                  className="h-11"
                  disabled={review.isPending}
                  onClick={() => approve(false, close)}
                >
                  No, not prepared
                </Button>
                <Button
                  variant="outline"
                  className="h-11 bg-card"
                  disabled={review.isPending}
                  onClick={() => approve(true, close)}
                >
                  Yes, already prepared
                </Button>
              </div>
            )}
          </FormDialog>
          <ReasonDialog
            title="Reject this cancellation?"
            description="The dishes stay on the order."
            label="Why is it rejected?"
            confirmLabel="Reject"
            trigger={
              <Button variant="outline" className="h-11 bg-card">
                Reject
              </Button>
            }
            onConfirm={async (note) => {
              await review.mutateAsync({ id: request.id, approve: false, prepared: null, note });
              toast.success("The cancellation was rejected.");
            }}
          />
        </div>
      )}
    </li>
  );
}

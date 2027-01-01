import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { roleName, type RoleId } from "@/config/roles";
import {
  rulesQuery,
  saveMethod,
  saveRules,
  type ApprovalPurpose,
  type PaymentMethod,
  type PurchasingRules,
} from "@/features/suppliers/suppliers-service";
import { useRecordAction } from "@/lib/database";
import { pesoExact } from "@/lib/format";

/** Roles that open Purchasing, so only they can ever be asked to approve. */
const approverRoles = ["administrator", "manager", "purchasing"] as const satisfies RoleId[];

const purposes = [
  { id: "purchase", title: "Purchases and deliveries" },
  { id: "payment", title: "Supplier payments" },
] as const satisfies { id: ApprovalPurpose; title: string }[];

function limitText(rules: PurchasingRules, role: RoleId, purpose: ApprovalPurpose): string {
  const limit = rules.limits.find((item) => item.role === role && item.purpose === purpose);
  if (!limit) return "Cannot approve";
  return limit.maxAmount === null ? "No limit" : `Up to ${pesoExact(limit.maxAmount)}`;
}

export function PurchasingRulesSection({
  restaurantId,
  canEdit,
}: {
  restaurantId: string;
  canEdit: boolean;
}) {
  const { data } = useSuspenseQuery(rulesQuery);
  const rules = data.find((item) => item.restaurantId === restaurantId);
  if (!rules) return null;
  return (
    <section className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Purchasing rules</h3>
        {canEdit && (
          <FormDialog
            title="Purchasing rules"
            description="Changes apply at once, also to what is already waiting for approval."
            trigger={
              <Button variant="outline" className="h-10 bg-card">
                <Pencil aria-hidden="true" /> Edit rules
              </Button>
            }
          >
            {(close) => <RulesForm rules={rules} close={close} />}
          </FormDialog>
        )}
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Rule label="Price alert" value={`${rules.priceAlertPct}% above the usual price`} />
        <Rule
          label="Price difference allowed"
          value={`${rules.priceTolerancePct}% from the order`}
        />
        <Rule
          label="Quantity difference allowed"
          value={`${rules.quantityTolerancePct}% from the order`}
        />
      </dl>
      <div className="grid gap-4 sm:grid-cols-2">
        {purposes.map((purpose) => (
          <div key={purpose.id}>
            <p className="text-sm text-muted-foreground">{purpose.title}: who may approve</p>
            <ul className="mt-1 divide-y">
              <li className="flex justify-between gap-4 py-1.5">
                <span>Owner</span>
                <span className="font-medium">No limit</span>
              </li>
              {approverRoles.map((role) => (
                <li key={role} className="flex justify-between gap-4 py-1.5">
                  <span>{roleName(role)}</span>
                  <span className="font-medium">{limitText(rules, role, purpose.id)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm text-muted-foreground">Ways to pay suppliers</h4>
          {canEdit && (
            <MethodDialog
              restaurantId={restaurantId}
              trigger={
                <Button variant="outline" className="h-10 bg-card">
                  <Plus aria-hidden="true" /> Add payment method
                </Button>
              }
            />
          )}
        </div>
        <ul className="mt-2 divide-y border-y">
          {rules.methods.map((method) => (
            <li key={method.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  {method.name} {!method.isActive && <StatusBadge active={false} />}
                </div>
                <p className="text-sm text-muted-foreground">
                  {method.needsReference ? "Needs a reference number" : "No reference needed"}
                </p>
              </div>
              {canEdit && (
                <MethodDialog
                  restaurantId={restaurantId}
                  method={method}
                  trigger={
                    <Button
                      variant="outline"
                      className="h-10 bg-card"
                      aria-label={`Edit ${method.name}`}
                    >
                      <Pencil aria-hidden="true" /> Edit
                    </Button>
                  }
                />
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Rule({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

type LimitKind = "none" | "amount" | "unlimited";
interface LimitDraft {
  role: RoleId;
  purpose: ApprovalPurpose;
  kind: LimitKind;
  amount: string;
}

function RulesForm({ rules, close }: { rules: PurchasingRules; close: () => void }) {
  const save = useRecordAction(saveRules);
  const [alert, setAlert] = useState(String(rules.priceAlertPct));
  const [price, setPrice] = useState(String(rules.priceTolerancePct));
  const [quantity, setQuantity] = useState(String(rules.quantityTolerancePct));
  const [limits, setLimits] = useState<LimitDraft[]>(() =>
    purposes.flatMap((purpose) =>
      approverRoles.map((role) => {
        const limit = rules.limits.find(
          (item) => item.role === role && item.purpose === purpose.id,
        );
        return {
          role,
          purpose: purpose.id,
          kind: !limit ? "none" : limit.maxAmount === null ? "unlimited" : "amount",
          amount: limit?.maxAmount ? String(limit.maxAmount) : "",
        };
      }),
    ),
  );
  const [problem, setProblem] = useState<string | null>(null);

  function change(target: LimitDraft, next: Partial<LimitDraft>) {
    setLimits(limits.map((limit) => (limit === target ? { ...limit, ...next } : limit)));
  }

  function submit() {
    setProblem(null);
    const missing = limits.find((limit) => limit.kind === "amount" && !(Number(limit.amount) > 0));
    if (missing) return setProblem(`Enter the limit of ${roleName(missing.role)}.`);
    save
      .mutateAsync({
        restaurantId: rules.restaurantId,
        priceAlertPct: Number(alert),
        priceTolerancePct: Number(price),
        quantityTolerancePct: Number(quantity),
        limits: limits
          .filter((limit) => limit.kind !== "none")
          .map((limit) => ({
            role: limit.role,
            purpose: limit.purpose,
            maxAmount: limit.kind === "amount" ? Number(limit.amount) : null,
          })),
      })
      .then(() => {
        toast.success("Purchasing rules saved.");
        close();
      })
      .catch((error: Error) => setProblem(error.message));
  }

  const percentProps = {
    type: "number",
    inputMode: "decimal",
    min: 0,
    max: 100,
    step: 0.01,
    required: true,
  } as const;

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <FormField
        label="Price alert (%)"
        hint="Warn when a price is this much above the usual price."
        value={alert}
        onChange={(event) => setAlert(event.target.value)}
        {...percentProps}
      />
      <FormField
        label="Price difference allowed (%)"
        hint="A delivery further from the ordered price needs approval."
        value={price}
        onChange={(event) => setPrice(event.target.value)}
        {...percentProps}
      />
      <FormField
        label="Quantity difference allowed (%)"
        hint="Covers extra, missing and rejected items."
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
        {...percentProps}
      />
      {purposes.map((purpose) => (
        <fieldset key={purpose.id} className="space-y-3 border-t pt-4">
          <legend className="float-left mb-3 w-full font-medium">{purpose.title}</legend>
          <div className="clear-both space-y-3">
            {limits
              .filter((limit) => limit.purpose === purpose.id)
              .map((limit) => (
                <div key={limit.role} className="grid grid-cols-2 gap-3">
                  <SelectField<LimitKind>
                    label={roleName(limit.role)}
                    value={limit.kind}
                    onChange={(kind) => change(limit, { kind })}
                    options={[
                      { value: "none", label: "Cannot approve" },
                      { value: "amount", label: "Up to an amount" },
                      { value: "unlimited", label: "No limit" },
                    ]}
                  />
                  {limit.kind === "amount" && (
                    <FormField
                      label="Limit (₱)"
                      aria-label={`Limit of ${roleName(limit.role)}, ${purpose.title}`}
                      type="number"
                      inputMode="decimal"
                      min={0.01}
                      step={0.01}
                      required
                      value={limit.amount}
                      onChange={(event) => change(limit, { amount: event.target.value })}
                    />
                  )}
                </div>
              ))}
          </div>
        </fieldset>
      ))}
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

function MethodDialog({
  restaurantId,
  method,
  trigger,
}: {
  restaurantId: string;
  method?: PaymentMethod;
  trigger: ReactNode;
}) {
  return (
    <FormDialog title={method ? `Edit ${method.name}` : "Add payment method"} trigger={trigger}>
      {(close) => (
        <MethodForm restaurantId={restaurantId} {...(method && { method })} close={close} />
      )}
    </FormDialog>
  );
}

function MethodForm({
  restaurantId,
  method,
  close,
}: {
  restaurantId: string;
  method?: PaymentMethod;
  close: () => void;
}) {
  const save = useRecordAction(saveMethod);
  const [id] = useState(() => method?.id ?? crypto.randomUUID());
  const [name, setName] = useState(method?.name ?? "");
  const [needsReference, setNeedsReference] = useState(method?.needsReference ?? true);
  const [isActive, setIsActive] = useState(method?.isActive ?? true);
  const referenceId = useId();
  const activeId = useId();
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save
          .mutateAsync({ id, restaurantId, name, needsReference, isActive })
          .then(() => {
            toast.success(`${name.trim()} was saved.`);
            close();
          })
          .catch(() => undefined);
      }}
    >
      <FormField
        label="Name"
        required
        maxLength={40}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={referenceId}>Needs a reference number</Label>
        <Switch id={referenceId} checked={needsReference} onCheckedChange={setNeedsReference} />
      </div>
      {method && (
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={activeId}>Can be chosen for new payments</Label>
          <Switch id={activeId} checked={isActive} onCheckedChange={setIsActive} />
        </div>
      )}
      <FormError message={save.error?.message ?? null} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

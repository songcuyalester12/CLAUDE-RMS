import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import {
  kitchenRulesQuery,
  productionRules,
  saveKitchenRules,
  type KitchenRules,
} from "./kitchen-rules-service";

export function KitchenRulesSection({
  restaurantId,
  canEdit,
}: {
  restaurantId: string;
  canEdit: boolean;
}) {
  const { data } = useSuspenseQuery(kitchenRulesQuery);
  const rules = data.find((entry) => entry.restaurantId === restaurantId);
  if (!rules) return null;
  const facts = [
    { label: "Portion difference allowed", value: `${rules.portionTolerancePct}%` },
    { label: "Batch difference allowed", value: `${rules.yieldTolerancePct}%` },
    {
      label: "Batches need approval",
      value: productionRules.find((rule) => rule.value === rules.productionRule)?.label ?? "",
    },
  ];
  return (
    <section className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Kitchen rules</h3>
        {canEdit && (
          <FormDialog
            title="Kitchen rules"
            description="The two limits are the starting values of new recipes. Recipes already approved keep their own."
            trigger={
              <Button variant="outline" className="h-10 bg-card" aria-label="Edit kitchen rules">
                <Pencil aria-hidden="true" /> Edit rules
              </Button>
            }
          >
            {(close) => <RulesForm rules={rules} close={close} />}
          </FormDialog>
        )}
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt className="text-sm text-muted-foreground">{fact.label}</dt>
            <dd className="font-medium">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function RulesForm({ rules, close }: { rules: KitchenRules; close: () => void }) {
  const save = useRecordAction(saveKitchenRules);
  const [portion, setPortion] = useState(String(rules.portionTolerancePct));
  const [batch, setBatch] = useState(String(rules.yieldTolerancePct));
  const [rule, setRule] = useState(rules.productionRule);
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
        save
          .mutateAsync({
            restaurantId: rules.restaurantId,
            portionTolerancePct: Number(portion),
            yieldTolerancePct: Number(batch),
            productionRule: rule,
          })
          .then(() => {
            toast.success("Kitchen rules saved.");
            close();
          })
          .catch(() => undefined);
      }}
    >
      <FormField
        label="Portion difference allowed (%)"
        hint="At 5%, a 200 g portion may weigh 190 to 210 g."
        value={portion}
        onChange={(event) => setPortion(event.target.value)}
        {...percentProps}
      />
      <FormField
        label="Batch difference allowed (%)"
        hint="How far the finished quantity and the ingredients used may be from the recipe."
        value={batch}
        onChange={(event) => setBatch(event.target.value)}
        {...percentProps}
      />
      <SelectField
        label="When a batch needs approval"
        value={rule}
        onChange={setRule}
        options={productionRules}
      />
      <FormError message={save.error?.message ?? null} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

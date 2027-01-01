import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { RecordHeader } from "@/components/shared/record-page";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { unitWord } from "@/config/inventory";
import { useAccess } from "@/features/access/access-context";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import { toBase, usableUnits } from "@/features/inventory/units";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { manilaToday } from "@/lib/dates";
import { exactQuantity, percent, type StockUnit } from "@/lib/format";
import { planQuery, recipesQuery, recordBatch, type BatchPlan } from "./recipes-service";
import { yieldPct } from "./statuses";

/** Rounded for reading, and precise enough for a kitchen scale. */
const amount = (value: number) => String(Math.round(value * 10_000) / 10_000);

export function BatchFormPage({ recipeId: startId }: { recipeId: string | undefined }) {
  const { access } = useAccess();
  const { branches, labelOf } = useBranches();
  const { data: recipes } = useSuspenseQuery(recipesQuery);
  const choices = recipes.filter((recipe) => recipe.kind === "batch" && recipe.current);
  const [recipeId, setRecipeId] = useState(startId ?? null);
  const recipe = choices.find((entry) => entry.id === recipeId);
  const places = branches.filter((branch) => branch.restaurantId === recipe?.restaurantId);
  const [chosenBranch, setBranch] = useState<string | null>(null);
  const branchId =
    places.find((branch) => branch.id === chosenBranch)?.id ??
    (places.length === 1 ? places[0]?.id : undefined);
  const planResult = useQuery({
    ...planQuery(recipe?.id ?? "", branchId ?? ""),
    enabled: recipe !== undefined && branchId !== undefined,
    // The form copies these values when it opens.
    staleTime: 0,
  });
  // Opens on fresh values, then stays open while they refresh, so nothing typed is lost.
  const plan = planResult.isFetchedAfterMount ? planResult.data : undefined;
  const failed = plan === null || (planResult.isError && plan === undefined);
  const restaurants = new Map(
    access.branches.map((branch) => [branch.restaurantId, branch.restaurantName]),
  );

  return (
    <div className="max-w-5xl space-y-5">
      <RecordHeader
        back={{ to: "/recipe-management/batches", label: "All batches" }}
        title="Record a batch"
      >
        <p>After cooking, record what was used and how much came out.</p>
      </RecordHeader>
      {choices.length === 0 ? (
        <EmptyNote>
          No prepared item has an approved recipe yet. Batches can be recorded once one is approved.
        </EmptyNote>
      ) : (
        <>
          <Panel title="What was made">
            <div className="grid gap-4 sm:grid-cols-2">
              <IngredientPicker
                label="Prepared item"
                placeholder="Choose what was made"
                value={recipe?.id ?? null}
                onChange={setRecipeId}
                options={choices.map((entry) => ({
                  id: entry.id,
                  name:
                    restaurants.size > 1
                      ? `${entry.subject}, ${restaurants.get(entry.restaurantId) ?? ""}`
                      : entry.subject,
                  code: entry.reference,
                }))}
              />
              {places.length > 1 && (
                <SelectField
                  label="Branch"
                  value={branchId ?? ""}
                  placeholder="Choose a branch"
                  onChange={setBranch}
                  options={places.map((branch) => ({
                    value: branch.id,
                    label: labelOf(branch.id),
                  }))}
                />
              )}
            </div>
          </Panel>
          {recipe && branchId && plan === undefined && !failed && (
            <p className="text-muted-foreground">Loading the recipe…</p>
          )}
          {failed && <EmptyNote>This recipe did not load. Go back and try again.</EmptyNote>}
          {branchId && plan && (
            <BatchForm key={`${plan.recipeId}-${branchId}`} plan={plan} branchId={branchId} />
          )}
        </>
      )}
    </div>
  );
}

interface UsedDraft {
  /** Null follows the recipe, so changing the number of batches updates it. */
  quantity: string | null;
  unit: StockUnit;
  locationId: string;
}

const startingDraft = (line: BatchPlan["lines"][number]): UsedDraft => ({
  quantity: null,
  unit: line.unit,
  locationId: line.locationId ?? "",
});

function BatchForm({ plan, branchId }: { plan: BatchPlan; branchId: string }) {
  const navigate = useNavigate();
  const save = useRecordAction(recordBatch);
  // Sent with the form, so pressing the button twice records one batch.
  const [id] = useState(() => crypto.randomUUID());
  const [batches, setBatches] = useState("1");
  const [actual, setActual] = useState("");
  const [unit, setUnit] = useState<StockUnit>(plan.outputUnit);
  const [locationId, setLocationId] = useState(plan.output.locationId ?? "");
  const [expiryDate, setExpiryDate] = useState("");
  const [remarks, setRemarks] = useState("");
  const [used, setUsed] = useState<Record<string, UsedDraft>>(() =>
    Object.fromEntries(plan.lines.map((line) => [line.ingredientId, startingDraft(line)])),
  );
  const [problem, setProblem] = useState<string | null>(null);

  const times = Number(batches) > 0 ? Number(batches) : 0;
  const locations = plan.locations.map((place) => ({ value: place.id, label: place.name }));
  const expected = plan.outputBase * times;
  const made = Number(actual) > 0 ? toBase(plan.output, Number(actual), unit) : null;
  const allowed = (value: number, standard: number) =>
    Math.abs(value - standard) <= (standard * plan.tolerancePct) / 100 + 0.0001;

  const lines = plan.lines.map((line) => {
    // A newly approved recipe version can add an ingredient while the form is open.
    const draft = used[line.ingredientId] ?? startingDraft(line);
    const standard = line.baseQuantity * times;
    const quantity = draft.quantity ?? amount(line.quantity * times);
    const base = toBase(line, Number(quantity), draft.unit) ?? 0;
    return { line, draft, quantity, base, standard, matches: allowed(base, standard) };
  });
  const differs =
    (made !== null && !allowed(made, expected)) || lines.some((entry) => !entry.matches);

  function change(line: BatchPlan["lines"][number], next: Partial<UsedDraft>) {
    const draft = used[line.ingredientId] ?? startingDraft(line);
    setUsed({ ...used, [line.ingredientId]: { ...draft, ...next } });
  }

  function submit() {
    setProblem(null);
    if (times <= 0) return setProblem("Enter how many batches were made.");
    if (made === null) return setProblem("Enter how much was made.");
    if (!locationId) return setProblem(`Choose where ${plan.output.name} is kept.`);
    const unplaced = lines.find((entry) => entry.base > 0 && !entry.draft.locationId);
    if (unplaced) return setProblem(`Choose where ${unplaced.line.name} came from.`);
    const blank = lines.find((entry) => entry.quantity.trim() === "");
    if (blank) return setProblem(`Enter how much ${blank.line.name} was used, or 0.`);
    if (differs && remarks.trim().length < 3) {
      return setProblem("Write why this batch differs from the recipe.");
    }
    save
      .mutateAsync({
        id,
        recipeId: plan.recipeId,
        branchId,
        batches: times,
        actual: Number(actual),
        unit,
        locationId,
        expiryDate: expiryDate || null,
        remarks,
        lines: lines.map((entry) => ({
          ingredientId: entry.line.ingredientId,
          quantity: Number(entry.quantity),
          unit: entry.draft.unit,
          locationId: entry.draft.locationId || null,
        })),
      })
      .then((outcome) => {
        toast.success(
          outcome.status === "posted"
            ? `${outcome.reference} was added to stock.`
            : `${outcome.reference} was sent for approval. Stock changes after that.`,
        );
        return navigate({ to: "/recipe-management/batches/$batchId", params: { batchId: id } });
      })
      .catch((error: Error) => setProblem(error.message));
  }

  const decimal = { type: "number", inputMode: "decimal", min: 0, step: "any" } as const;
  const unitOptions = (item: Parameters<typeof usableUnits>[0]) =>
    usableUnits(item).map((value) => ({ value, label: unitWord(value) }));

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Panel
        title="Finished quantity"
        description={`Recipe ${plan.reference}, version ${plan.version}. One batch makes ${exactQuantity(plan.outputQuantity, plan.outputUnit)}.`}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="col-span-2 sm:col-span-1">
              <FormField
                label="Batches made"
                hint={
                  times > 0 ? `Expected: ${exactQuantity(expected, plan.output.baseUnit)}` : " "
                }
                {...decimal}
                required
                value={batches}
                onChange={(event) => setBatches(event.target.value)}
              />
            </div>
            <FormField
              label="Actually made"
              hint="Measure it."
              {...decimal}
              required
              value={actual}
              onChange={(event) => setActual(event.target.value)}
            />
            <SelectField
              label="Unit"
              value={unit}
              onChange={setUnit}
              options={unitOptions(plan.output)}
            />
            <div className="col-span-2 sm:col-span-1">
              <SelectField
                label="Kept in"
                value={locationId}
                onChange={setLocationId}
                options={locations}
              />
            </div>
          </div>
          {made !== null && expected > 0 && (
            <p
              className={
                allowed(made, expected) ? "text-sm" : "text-sm font-medium text-destructive"
              }
            >
              Production yield: {percent(yieldPct(made, expected))} of what the recipe expects
              {made !== expected &&
                `, ${exactQuantity(Math.round(Math.abs(made - expected) * 10_000) / 10_000, plan.output.baseUnit)} ${made > expected ? "more" : "less"}`}
              .
            </p>
          )}
          <div className="sm:max-w-60">
            <FormField
              label="Use before (optional)"
              type="date"
              min={manilaToday()}
              value={expiryDate}
              onChange={(event) => setExpiryDate(event.target.value)}
            />
          </div>
        </div>
      </Panel>

      <Panel
        title="Ingredients used"
        description="Filled in from the recipe. Change a quantity when you used more or less."
      >
        <ul className="divide-y">
          {lines.map(({ line, draft, quantity, standard, matches }) => (
            <li key={line.ingredientId} className="space-y-2 py-4 first:pt-0 last:pb-0">
              <p className="font-medium">{line.name}</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <FormField
                  label="Used"
                  aria-label={`Used ${line.name}`}
                  {...decimal}
                  required
                  value={quantity}
                  onChange={(event) => change(line, { quantity: event.target.value })}
                />
                <SelectField
                  label="Unit"
                  value={draft.unit}
                  onChange={(next) => change(line, { unit: next })}
                  options={unitOptions(line)}
                />
                <div className="col-span-2 sm:col-span-1">
                  <SelectField
                    label="Taken from"
                    value={draft.locationId}
                    onChange={(next) => change(line, { locationId: next })}
                    options={locations}
                  />
                </div>
              </div>
              <p
                className={
                  matches ? "text-sm text-muted-foreground" : "text-sm font-medium text-destructive"
                }
              >
                The recipe says{" "}
                {exactQuantity(Math.round(standard * 10_000) / 10_000, line.baseUnit)}
                {line.stock !== null && `. In stock: ${exactQuantity(line.stock, line.baseUnit)}`}
              </p>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Finish">
        <div className="space-y-4">
          <TextAreaField
            label={differs ? "Why it differs from the recipe" : "Remarks (optional)"}
            value={remarks}
            onChange={(event) => setRemarks(event.target.value)}
          />
          {differs && (
            <p className="text-sm text-muted-foreground">
              More than {percent(plan.tolerancePct)} away from the recipe, so it may need approval
              before stock changes.
            </p>
          )}
          <FormError message={problem} />
          <Button type="submit" className="h-11 w-full sm:w-auto sm:px-8" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Record batch"}
          </Button>
        </div>
      </Panel>
    </form>
  );
}

import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { SelectField } from "@/components/shared/select-field";
import { TextAreaField } from "@/components/shared/text-area-field";
import { Button } from "@/components/ui/button";
import { stockUnits, unitWord } from "@/config/inventory";
import { useAccess } from "@/features/access/access-context";
import { profitability } from "@/features/costing/profit";
import { IngredientForm } from "@/features/inventory/ingredient-form";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import { ingredientsQuery } from "@/features/inventory/inventory-service";
import { metricFactor, unitFactor, usableUnits } from "@/features/inventory/units";
import { useBranches } from "@/features/inventory/use-branches";
import { menuQuery } from "@/features/menu/menu-service";
import { kitchenRulesQuery } from "@/features/settings/kitchen-rules-service";
import { useRecordAction } from "@/lib/database";
import { exactQuantity, percent, pesoExact, unitCost, type StockUnit } from "@/lib/format";
import { expectedFinish, recipeCost } from "./recipe-cost";
import {
  emptyRecipeLine,
  readRecipeLines,
  RecipeLinesEditor,
  type RecipeLineDraft,
} from "./recipe-lines-editor";
import {
  recipesQuery,
  saveRecipe,
  type Recipe,
  type RecipeKind,
  type RecipeVersion,
} from "./recipes-service";
import { useUnitCosts } from "./use-unit-costs";

const servingUnits = stockUnits
  .filter((unit) => unit.id !== "sack")
  .map((unit) => ({ value: unit.id, label: unit.one }));

interface RecipeFormProps {
  /** Leave out to write a new recipe. */
  recipe?: Recipe;
  /** The draft being continued, or the version a revision starts from. */
  from?: RecipeVersion | undefined;
  /** What a new recipe is for, when the person came from that page. */
  start?: { itemId?: string; outputId?: string };
}

const text = (value: number | null | undefined) => (value == null ? "" : String(value));
const numberOrNull = (value: string) => (Number(value) > 0 ? Number(value) : null);

export function RecipeForm({ recipe, from, start }: RecipeFormProps) {
  const navigate = useNavigate();
  const { access } = useAccess();
  const { branches: allBranches } = useBranches();
  const { data: ingredients } = useSuspenseQuery(ingredientsQuery);
  const { data: menu } = useSuspenseQuery(menuQuery);
  const { data: recipes } = useSuspenseQuery(recipesQuery);
  const save = useRecordAction(saveRecipe);

  const startItem = menu.items.find((item) => item.id === start?.itemId);
  const startOutput = ingredients.find((item) => item.id === start?.outputId);
  const restaurants = [
    ...new Map(allBranches.map((branch) => [branch.restaurantId, branch.restaurantName])),
  ].map(([value, label]) => ({ value, label }));

  const isDraft = from?.status === "draft";
  // Sent with the form, so pressing the button twice makes one version.
  const [versionId] = useState(() => (from && isDraft ? from.id : crypto.randomUUID()));
  const [recipeId] = useState(() => recipe?.id ?? crypto.randomUUID());
  const versionNumber = !recipe
    ? 1
    : from && isDraft
      ? from.version
      : Math.max(0, ...recipe.versions.map((version) => version.version)) + 1;

  const [restaurantId, setRestaurantId] = useState(
    recipe?.restaurantId ??
      startItem?.restaurantId ??
      startOutput?.restaurantId ??
      (restaurants.length === 1 ? restaurants[0]?.value : undefined) ??
      "",
  );
  const [kind, setKind] = useState<RecipeKind>(recipe?.kind ?? (startOutput ? "batch" : "menu"));
  const [itemId, setItemId] = useState(recipe?.menuItemId ?? startItem?.id ?? null);
  const [outputId, setOutputId] = useState(recipe?.outputId ?? startOutput?.id ?? null);
  const [name, setName] = useState(from?.name ?? "");
  const [servings, setServings] = useState(from ? text(from.servings) : "1");
  const [servingSize, setServingSize] = useState(text(from?.servingSize));
  const [servingUnit, setServingUnit] = useState<StockUnit>(from?.servingUnit ?? "g");
  const [sizes, setSizes] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(from?.sizes ?? {}).map(([id, value]) => [id, String(value)])),
  );
  const [output, setOutput] = useState(text(from?.outputQuantity));
  const [chosenOutputUnit, setOutputUnit] = useState<StockUnit | null>(from?.outputUnit ?? null);
  const [cookingYield, setCookingYield] = useState(from ? text(from.cookingYieldPct) : "100");
  // Null until it is typed: the restaurant's own limit from Settings.
  const [ownTolerance, setTolerance] = useState(from ? text(from.tolerancePct) : null);
  const [instructions, setInstructions] = useState(from?.instructions ?? "");
  const [changeNote, setChangeNote] = useState(isDraft ? (from?.changeNote ?? "") : "");
  const [lines, setLines] = useState<RecipeLineDraft[]>(() =>
    from
      ? from.lines.map((line) => ({
          key: line.ingredientId,
          ingredientId: line.ingredientId,
          quantity: String(line.quantity),
          unit: line.unit,
          loss: line.lossPct > 0 ? String(line.lossPct) : "",
          isPackaging: line.isPackaging,
          takeoutOnly: line.takeoutOnly,
        }))
      : [emptyRecipeLine(false)],
  );
  const [problem, setProblem] = useState<string | null>(null);

  const { data: rules } = useSuspenseQuery(kitchenRulesQuery);
  const rule = rules.find((entry) => entry.restaurantId === restaurantId);
  const tolerance =
    ownTolerance ?? text(kind === "menu" ? rule?.portionTolerancePct : rule?.yieldTolerancePct);

  const branchCosts = useUnitCosts(restaurantId);
  const [shownBranch, setShownBranch] = useState<string | null>(null);
  const shown = branchCosts.find((entry) => entry.branchId === shownBranch) ?? branchCosts[0];

  const item = menu.items.find((entry) => entry.id === itemId);
  const made = ingredients.find((entry) => entry.id === outputId);
  const outputUnit =
    made && chosenOutputUnit && usableUnits(made).includes(chosenOutputUnit)
      ? chosenOutputUnit
      : (made?.baseUnit ?? "kg");
  const taken = new Set(recipes.flatMap((entry) => entry.menuItemId ?? entry.outputId ?? []));
  const itemChoices = menu.items.filter(
    (entry) =>
      entry.restaurantId === restaurantId && entry.kind !== "combo" && !taken.has(entry.id),
  );
  const outputChoices = ingredients.filter(
    (entry) =>
      entry.restaurantId === restaurantId &&
      entry.category === "prepared" &&
      entry.isActive &&
      !taken.has(entry.id),
  );
  const usable = ingredients.filter(
    (entry) =>
      entry.restaurantId === restaurantId &&
      entry.id !== outputId &&
      (entry.isActive || lines.some((line) => line.ingredientId === entry.id)),
  );
  const food = lines.filter((line) => !line.isPackaging);
  const packaging = lines.filter((line) => line.isPackaging);
  const used = new Set(lines.flatMap((line) => line.ingredientId ?? []));

  const { ready, problem: lineProblem } = readRecipeLines(lines, usable);
  const cost = recipeCost(ready, shown?.unitCosts ?? {});
  const finish = expectedFinish(
    ready.filter((line) => !line.isPackaging),
    Number(cookingYield) || 100,
  );

  // What the expected finished weight means in the units of this recipe.
  const servingFactor = metricFactor("kg", servingUnit) ?? metricFactor("L", servingUnit);
  const fitServings =
    finish && servingFactor && Number(servingSize) > 0
      ? Math.floor((finish / (Number(servingSize) * servingFactor)) * 100 + 0.0001) / 100
      : null;
  const outputFactor = metricFactor("kg", outputUnit) ?? metricFactor("L", outputUnit);
  const fitOutput = finish && outputFactor ? Math.round((finish / outputFactor) * 100) / 100 : null;

  const count = kind === "menu" ? Number(servings) : 0;
  const perServing =
    cost.food !== null && ready.some((line) => !line.isPackaging) && count > 0
      ? cost.food / count
      : null;
  const outputBase = made ? Number(output) * (unitFactor(made, outputUnit) ?? 0) : 0;

  function submit(send: boolean) {
    setProblem(null);
    if (!restaurantId) return setProblem("Choose a restaurant.");
    if (kind === "menu" && !itemId) return setProblem("Choose the menu item.");
    if (kind === "batch" && !outputId) return setProblem("Choose the prepared item.");
    if (lineProblem) return setProblem(lineProblem);
    if (send) {
      if (!ready.some((line) => !line.isPackaging))
        return setProblem("Add at least one ingredient.");
      if (kind === "menu" && !(count > 0 && Number(servingSize) > 0)) {
        return setProblem("Enter how many servings it makes and the size of one serving.");
      }
      if (kind === "batch" && !(Number(output) > 0)) {
        return setProblem("Enter how much finished product one batch makes.");
      }
      if (versionNumber > 1 && changeNote.trim().length < 3) {
        return setProblem("Write what changed and why.");
      }
    }
    save
      .mutateAsync({
        versionId,
        recipeId,
        restaurantId,
        kind,
        menuItemId: kind === "menu" ? itemId : null,
        outputId: kind === "batch" ? outputId : null,
        name: name.trim() || item?.name || made?.name || "",
        servings: numberOrNull(servings),
        servingSize: numberOrNull(servingSize),
        servingUnit: numberOrNull(servingSize) ? servingUnit : null,
        sizes: Object.fromEntries(
          (item?.sizes ?? []).flatMap((size) => {
            const value = item?.sizes.length === 1 ? 1 : Number(sizes[size.id] ?? "");
            return value > 0 ? [[size.id, value]] : [];
          }),
        ),
        outputQuantity: kind === "batch" ? numberOrNull(output) : null,
        outputUnit: kind === "batch" && numberOrNull(output) ? outputUnit : null,
        cookingYieldPct: Number(cookingYield) || 100,
        tolerancePct: Number(tolerance),
        instructions,
        changeNote,
        lines: ready,
        submit: send,
      })
      .then((outcome) => {
        toast.success(
          !send
            ? `${outcome.reference} was saved as a draft.`
            : outcome.status === "approved"
              ? `${outcome.reference}, version ${outcome.version}, is now in use.`
              : `${outcome.reference} was sent for approval.`,
        );
        return navigate({ to: "/recipe-management/recipes/$recipeId", params: { recipeId } });
      })
      .catch((error: Error) => setProblem(error.message));
  }

  const decimal = { type: "number", inputMode: "decimal", min: 0, step: "any" } as const;
  const target = menu.items.find((entry) => entry.id === itemId)?.targetPct ?? null;
  const tax = access.branches.find((branch) => branch.id === shown?.branchId)?.tax;

  return (
    <form
      className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]"
      onSubmit={(event) => {
        event.preventDefault();
        submit(true);
      }}
    >
      <div className="min-w-0 space-y-5">
        <Panel title="What it makes">
          <div className="space-y-4">
            {!recipe && (
              <div className="grid gap-4 sm:grid-cols-2">
                {restaurants.length > 1 && (
                  <SelectField
                    label="Restaurant"
                    value={restaurantId}
                    options={restaurants}
                    placeholder="Choose a restaurant"
                    onChange={(next) => {
                      setRestaurantId(next);
                      setItemId(null);
                      setOutputId(null);
                      setLines([emptyRecipeLine(false)]);
                    }}
                  />
                )}
                <SelectField<RecipeKind>
                  label="This recipe makes"
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: "menu", label: "A menu item" },
                    { value: "batch", label: "A prepared item for stock" },
                  ]}
                  hint={
                    kind === "batch"
                      ? "Sauces, marinades, cooked rice and other items made ahead."
                      : "Made when ordered, or in a pot for many servings."
                  }
                />
              </div>
            )}
            {!recipe && kind === "menu" && restaurantId && (
              <IngredientPicker
                label="Menu item"
                placeholder={
                  itemChoices.length === 0 ? "Every menu item has a recipe" : "Choose a menu item"
                }
                value={itemId}
                onChange={setItemId}
                options={itemChoices}
              />
            )}
            {!recipe && kind === "batch" && restaurantId && (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <IngredientPicker
                    label="Prepared item"
                    placeholder="Choose a prepared item"
                    value={outputId}
                    onChange={setOutputId}
                    options={outputChoices}
                  />
                </div>
                <FormDialog
                  title="Add prepared item"
                  description="It gets its own stock, like any ingredient."
                  trigger={
                    <Button type="button" variant="outline" className="h-11 bg-card">
                      New
                    </Button>
                  }
                >
                  {(close) => (
                    <IngredientForm
                      preparedFor={restaurantId}
                      onSaved={(id) => {
                        setOutputId(id);
                        close();
                      }}
                    />
                  )}
                </FormDialog>
              </div>
            )}
            <FormField
              label="Recipe name"
              maxLength={80}
              placeholder={item?.name ?? made?.name ?? ""}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        </Panel>

        <Panel
          title="Ingredients"
          description="For the whole recipe. Enter what goes into the pot, after peeling and trimming."
        >
          {usable.length === 0 ? (
            <p className="text-muted-foreground">
              {restaurantId
                ? "This restaurant has no ingredients yet. Add them in Inventory first."
                : "Choose a restaurant first."}
            </p>
          ) : (
            <RecipeLinesEditor
              lines={food}
              onChange={(next) => setLines([...next, ...packaging])}
              options={usable.filter(
                (entry) =>
                  !["packaging", "cleaning"].includes(entry.category) ||
                  food.some((line) => line.ingredientId === entry.id),
              )}
              used={used}
              isPackaging={false}
              unitCosts={shown?.unitCosts ?? null}
            />
          )}
        </Panel>

        {kind === "menu" && usable.length > 0 && (
          <Panel
            title="Packaging"
            description="For one item sold, not for the whole recipe. Counted apart from food."
          >
            {usable.some((entry) => entry.category === "packaging") || packaging.length > 0 ? (
              <RecipeLinesEditor
                lines={packaging}
                onChange={(next) => setLines([...food, ...next])}
                options={usable.filter((entry) => entry.category === "packaging")}
                used={used}
                isPackaging
                unitCosts={shown?.unitCosts ?? null}
              />
            ) : (
              <p className="text-muted-foreground">
                No packaging yet. Add boxes, cups and bags in Inventory, in the Packaging category.
              </p>
            )}
          </Panel>
        )}

        <Panel title="How to prepare it">
          <TextAreaField
            label="Preparation steps"
            rows={8}
            maxLength={8000}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </Panel>
      </div>

      <div className="min-w-0 space-y-5">
        <Panel title={kind === "menu" ? "Servings" : "Finished quantity"}>
          <div className="space-y-4">
            <FormField
              label="Cooking yield (%)"
              hint="What is left of the weight after cooking. Meat shrinks below 100, rice grows above it."
              {...decimal}
              max={1000}
              value={cookingYield}
              onChange={(event) => setCookingYield(event.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                label={kind === "menu" ? "One serving is" : "One serving (optional)"}
                {...decimal}
                value={servingSize}
                onChange={(event) => setServingSize(event.target.value)}
              />
              <SelectField
                label="Unit"
                value={servingUnit}
                onChange={setServingUnit}
                options={servingUnits}
              />
            </div>
            {kind === "menu" ? (
              <>
                <FormField
                  label="Servings this recipe makes"
                  {...decimal}
                  value={servings}
                  onChange={(event) => setServings(event.target.value)}
                />
                {finish && fitServings !== null && fitServings > 0 && (
                  <Suggestion
                    text={`About ${exactQuantity(finish, metricFactor("L", servingUnit) ? "L" : "kg")} when cooked, enough for ${fitServings} servings.`}
                    action={`Use ${fitServings} servings`}
                    onUse={() => setServings(String(fitServings))}
                    hidden={Number(servings) === fitServings}
                  />
                )}
                {item && item.sizes.length > 1 && (
                  <fieldset className="space-y-3 border-t pt-4">
                    <legend className="float-left mb-3 w-full font-medium">
                      Servings each size uses
                    </legend>
                    <div className="clear-both grid grid-cols-2 gap-3">
                      {item.sizes.map((size) => (
                        <FormField
                          key={size.id}
                          label={size.name}
                          {...decimal}
                          value={sizes[size.id] ?? ""}
                          onChange={(event) =>
                            setSizes({ ...sizes, [size.id]: event.target.value })
                          }
                        />
                      ))}
                    </div>
                  </fieldset>
                )}
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    label="One batch makes"
                    {...decimal}
                    value={output}
                    onChange={(event) => setOutput(event.target.value)}
                  />
                  <SelectField
                    label="Unit"
                    value={outputUnit}
                    disabled={!made}
                    onChange={setOutputUnit}
                    options={(made ? usableUnits(made) : []).map((id) => ({
                      value: id,
                      label: unitWord(id),
                    }))}
                  />
                </div>
                {fitOutput && (
                  <Suggestion
                    text={`From the ingredients and the cooking yield, about ${exactQuantity(fitOutput, outputUnit)}.`}
                    action={`Use ${exactQuantity(fitOutput, outputUnit)}`}
                    onUse={() => setOutput(String(fitOutput))}
                    hidden={Number(output) === fitOutput}
                  />
                )}
              </>
            )}
            <FormField
              label={
                kind === "menu" ? "Portion difference allowed (%)" : "Batch difference allowed (%)"
              }
              hint={
                kind === "menu"
                  ? "A portion further from the standard is flagged."
                  : "A batch further from this recipe needs approval."
              }
              {...decimal}
              max={100}
              required
              value={tolerance}
              onChange={(event) => setTolerance(event.target.value)}
            />
          </div>
        </Panel>

        <Panel title={shown?.label ? `Cost, ${shown.label}` : "Cost"}>
          <div className="space-y-4">
            {branchCosts.length > 1 && shown && (
              <SelectField
                label="Show costs of"
                value={shown.branchId}
                onChange={setShownBranch}
                options={branchCosts.map((entry) => ({
                  value: entry.branchId,
                  label: entry.label ?? "",
                }))}
              />
            )}
            <dl className="space-y-2">
              <CostLine label="Ingredients, whole recipe" value={ready.length ? cost.food : null} />
              {kind === "menu" ? (
                <>
                  <CostLine label="Food cost per serving" value={perServing} strong />
                  {packaging.length > 0 && (
                    <CostLine label="Packaging, takeout" value={cost.packagingTakeout} />
                  )}
                  {perServing !== null && tax && target && (
                    <CostLine
                      label={`Recommended price for ${percent(target, 0)}`}
                      value={
                        profitability({
                          price: null,
                          tax,
                          food: perServing,
                          packaging: 0,
                          targetPct: target,
                        }).recommendedPrice
                      }
                    />
                  )}
                </>
              ) : (
                made && (
                  <div className="flex items-baseline justify-between gap-4 font-semibold">
                    <dt>Cost of the finished item</dt>
                    <dd className="tabular-nums">
                      {cost.food !== null && ready.length > 0 && outputBase > 0
                        ? unitCost(cost.food / outputBase, made.baseUnit)
                        : "Not yet"}
                    </dd>
                  </div>
                )
              )}
            </dl>
            {cost.missing.length > 0 && shown && (
              <p className="text-sm font-medium text-destructive">
                Cost missing: {cost.missing.join(", ")}.
              </p>
            )}
            {versionNumber > 1 && (
              <TextAreaField
                label="What changed, and why"
                value={changeNote}
                onChange={(event) => setChangeNote(event.target.value)}
              />
            )}
            <FormError message={problem} />
            <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
              {save.isPending
                ? "Saving…"
                : access.role === "owner"
                  ? "Approve and use this recipe"
                  : "Send for approval"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full bg-card"
              disabled={save.isPending}
              onClick={() => submit(false)}
            >
              Save as draft
            </Button>
          </div>
        </Panel>
      </div>
    </form>
  );
}

function CostLine({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: number | null;
  strong?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? "flex items-baseline justify-between gap-4 font-semibold"
          : "flex items-baseline justify-between gap-4"
      }
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value === null ? "Not yet" : pesoExact(value)}</dd>
    </div>
  );
}

function Suggestion({
  text: message,
  action,
  onUse,
  hidden,
}: {
  text: string;
  action: string;
  onUse: () => void;
  hidden: boolean;
}) {
  return (
    <div className="space-y-2 text-sm text-muted-foreground">
      <p>{message}</p>
      {!hidden && (
        <Button type="button" variant="outline" className="h-10 bg-card" onClick={onUse}>
          {action}
        </Button>
      )}
    </div>
  );
}

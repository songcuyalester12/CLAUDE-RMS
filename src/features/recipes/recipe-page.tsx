import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CookingPot, Pencil } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DecisionButtons } from "@/components/shared/decision-buttons";
import { Panel } from "@/components/shared/panel";
import { Facts, HistoryPanel, RecordHeader, RecordMissing } from "@/components/shared/record-page";
import { RecordStatus } from "@/components/shared/record-status";
import { RecordTable, type RecordColumn } from "@/components/shared/record-table";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { exactQuantity, percent, pesoExact, unitCost } from "@/lib/format";
import { recipeCost } from "./recipe-cost";
import {
  cancelRecipeVersion,
  recipeQuery,
  reviewRecipe,
  type Recipe,
  type RecipeLine,
  type RecipeVersion,
} from "./recipes-service";
import { recipeLook } from "./statuses";
import { useUnitCosts, type BranchCosts } from "./use-unit-costs";

const back = { to: "/recipe-management", label: "All recipes" } as const;

export function RecipeMissing() {
  return <RecordMissing what="Recipe" back={back} />;
}

export function RecipePage({ id }: { id: string }) {
  const { can } = useAccess();
  const { data: recipe } = useSuspenseQuery(recipeQuery(id));
  const review = useRecordAction(reviewRecipe);
  const cancel = useRecordAction(cancelRecipeVersion);
  const costs = useUnitCosts(recipe?.restaurantId ?? null);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!recipe) return <RecipeMissing />;

  const canManage = recipe.canManage && can("recipes.manage");
  const versions = canManage
    ? recipe.versions
    : recipe.versions.filter((version) => version.status === "approved");
  const current = versions.find((version) => version.status === "approved");
  const open = versions.find((version) => ["draft", "pending"].includes(version.status));
  const shown =
    versions.find((version) => version.id === chosen) ??
    // Whoever has to decide sees what they decide on.
    (open?.canReview ? open : undefined) ??
    current ??
    versions[0];
  if (!shown) return <RecipeMissing />;

  return (
    <div className="max-w-6xl space-y-5">
      <RecordHeader
        back={back}
        title={recipe.subject}
        status={
          <RecordStatus
            {...recipeLook(shown.status)}
            label={`Version ${shown.version}: ${recipeLook(shown.status).label.toLowerCase()}`}
          />
        }
        actions={
          <>
            {shown.canReview && (
              <DecisionButtons
                id={shown.id}
                reference={`${recipe.reference}, version ${shown.version}`}
                review={review}
                rejectNote={
                  current
                    ? "The version in use stays."
                    : "The recipe stays without a version in use."
                }
              />
            )}
            {recipe.kind === "batch" && current && can("production.record") && (
              <Button asChild className="h-11">
                <Link to="/recipe-management/batches/new" search={{ recipe: recipe.id }}>
                  <CookingPot aria-hidden="true" /> Record a batch
                </Link>
              </Button>
            )}
            {canManage && (!open || open.canEdit) && (
              <Button asChild variant="outline" className="h-11 bg-card">
                <Link
                  to="/recipe-management/recipes/$recipeId/edit"
                  params={{ recipeId: recipe.id }}
                >
                  <Pencil aria-hidden="true" /> {open ? "Continue the draft" : "Revise recipe"}
                </Link>
              </Button>
            )}
            {canManage && open?.canCancel && (
              <ConfirmDialog
                trigger={
                  <Button
                    variant="ghost"
                    className="h-11 text-destructive hover:text-destructive"
                    disabled={cancel.isPending}
                  >
                    Discard version {open.version}
                  </Button>
                }
                title={`Discard version ${open.version}?`}
                description="It stays in the history but cannot be used. The version in use does not change."
                confirmLabel="Discard"
                onConfirm={() =>
                  void cancel
                    .mutateAsync(open.id)
                    .then(() => {
                      setChosen(null);
                      toast.success(`Version ${open.version} was discarded.`);
                    })
                    .catch((error: Error) => toast.error(error.message))
                }
              />
            )}
          </>
        }
      >
        <p>
          {recipe.reference}. {recipe.kind === "batch" ? "Prepared item" : "Menu item"}
          {shown.name !== recipe.subject && `. ${shown.name}`}
        </p>
      </RecordHeader>

      {versions.length > 1 && (
        <div className="max-w-md">
          <SelectField
            label="Version shown"
            value={shown.id}
            onChange={setChosen}
            options={versions.map((version) => ({
              value: version.id,
              label: `Version ${version.version}, ${recipeLook(version.status).label.toLowerCase()}`,
            }))}
          />
        </div>
      )}

      <VersionDetails recipe={recipe} version={shown} costs={costs} />

      {recipe.usedIn.length > 0 && (
        <Panel title="Used in">
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {recipe.usedIn.map((entry) => (
              <li key={entry.id}>
                <Link
                  to="/recipe-management/recipes/$recipeId"
                  params={{ recipeId: entry.id }}
                  className="font-medium underline underline-offset-4"
                >
                  {entry.subject}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {canManage && recipe.history.length > 0 && <HistoryPanel entries={recipe.history} />}
    </div>
  );
}

function VersionDetails({
  recipe,
  version,
  costs,
}: {
  recipe: Recipe;
  version: RecipeVersion;
  costs: readonly BranchCosts[];
}) {
  // An earlier version shows what it cost then. The others show today's cost.
  const past = version.status === "replaced";
  const { access } = useAccess();
  const cost = costs[0];
  const pastCost = version.costWhenApproved?.find((entry) => entry.branchId === cost?.branchId);
  const unitCosts = past ? (pastCost?.unitCosts ?? {}) : (cost?.unitCosts ?? {});

  function columns(kind: "ingredient" | "packaging"): RecordColumn<RecipeLine>[] {
    return [
      {
        header: kind === "ingredient" ? "Ingredient" : "Packaging",
        wide: true,
        cell: (line) => (
          <>
            {line.recipeId ? (
              <Link
                to="/recipe-management/recipes/$recipeId"
                params={{ recipeId: line.recipeId }}
                className="font-medium underline underline-offset-4"
              >
                {line.name}
              </Link>
            ) : (
              <span className="font-medium">{line.name}</span>
            )}
            {line.recipeId && <span className="block text-muted-foreground">Prepared item</span>}
            {!line.isActive && <span className="block text-destructive">Deactivated</span>}
          </>
        ),
      },
      {
        header: "Quantity",
        numeric: true,
        cell: (line) => exactQuantity(line.quantity, line.unit),
      },
      ...(kind === "ingredient"
        ? [
            {
              header: "Lost in preparation",
              numeric: true,
              cell: (line: RecipeLine) => (line.lossPct > 0 ? percent(line.lossPct) : "None"),
            },
          ]
        : [
            {
              header: "Used for",
              cell: (line: RecipeLine) => (line.takeoutOnly ? "Takeout only" : "Every order"),
            },
          ]),
      {
        header: "Taken from stock",
        numeric: true,
        cell: (line) => exactQuantity(line.baseQuantity, line.baseUnit),
      },
      ...(cost
        ? [
            {
              header: past ? "Cost then" : "Cost now",
              numeric: true,
              cell: (line: RecipeLine) => {
                const each = unitCosts[line.ingredientId];
                if (!each) {
                  return <span className="font-medium text-destructive">No cost yet</span>;
                }
                return (
                  <>
                    <span className="block font-medium">{pesoExact(line.baseQuantity * each)}</span>
                    <span className="block text-muted-foreground">
                      {unitCost(each, line.baseUnit)}
                      {!past && cost.estimated.has(line.ingredientId) && ", from its recipe"}
                    </span>
                  </>
                );
              },
            },
          ]
        : []),
    ];
  }

  const food = version.lines.filter((line) => !line.isPackaging);
  const packaging = version.lines.filter((line) => line.isPackaging);
  const sizes = recipe.sizes.filter((size) => version.sizes[size.id] !== undefined);

  return (
    <>
      <Panel title={recipe.kind === "batch" ? "One batch" : "Portion"}>
        <Facts
          facts={[
            recipe.kind === "batch" && {
              label: "Finished quantity",
              value:
                version.outputQuantity && version.outputUnit
                  ? exactQuantity(version.outputQuantity, version.outputUnit)
                  : "Not set",
            },
            (recipe.kind === "menu" || version.servingSize !== null) && {
              label: "One serving",
              value:
                version.servingSize && version.servingUnit
                  ? exactQuantity(version.servingSize, version.servingUnit)
                  : "Not set",
            },
            recipe.kind === "menu" && {
              label: "Servings this recipe makes",
              value: version.servings ?? "Not set",
            },
            recipe.sizes.length > 1 && {
              label: "Servings each size uses",
              value: sizes.map((size) => `${size.name}: ${version.sizes[size.id]}`).join(", "),
            },
            { label: "Cooking yield", value: percent(version.cookingYieldPct) },
            {
              label:
                recipe.kind === "batch" ? "Batch difference allowed" : "Portion difference allowed",
              value: percent(version.tolerancePct),
            },
            version.approvedAt !== null && {
              label: "Approved",
              value: `${formatDateTime(version.approvedAt)}, ${version.reviewedBy ?? ""}`,
            },
            version.replacedAt !== null && {
              label: "Replaced",
              value: formatDateTime(version.replacedAt),
            },
            version.changeNote !== null && { label: "What changed", value: version.changeNote },
            version.status === "rejected" && {
              label: "Why it was rejected",
              value: version.reviewNote ?? "",
            },
          ]}
        />
      </Panel>

      <RecordTable
        caption="Ingredients"
        columns={columns("ingredient")}
        rows={food}
        rowKey={(line) => line.ingredientId}
      />
      {packaging.length > 0 && (
        <section aria-label="Packaging" className="space-y-2">
          <p className="text-sm text-muted-foreground">Packaging, for one item sold</p>
          <RecordTable
            caption="Packaging"
            columns={columns("packaging")}
            rows={packaging}
            rowKey={(line) => line.ingredientId}
          />
        </section>
      )}

      {costs.length > 0 && (
        <Panel
          title="What it costs"
          description={
            version.costWhenApproved
              ? "The cost on the day of approval never changes. The cost today follows your ingredient costs."
              : "From today's ingredient costs."
          }
        >
          <div className="space-y-5">
            {costs.map((branch) => (
              <CostSummary
                key={branch.branchId}
                recipe={recipe}
                version={version}
                branch={branch}
                past={past}
              />
            ))}
          </div>
        </Panel>
      )}

      <Panel title="How to prepare it">
        {version.instructions ? (
          <p className="max-w-prose whitespace-pre-line">{version.instructions}</p>
        ) : (
          <p className="text-muted-foreground">
            No steps yet.{access.role === "kitchen" && " Ask your manager to add them."}
          </p>
        )}
      </Panel>
    </>
  );
}

function CostSummary({
  recipe,
  version,
  branch,
  past,
}: {
  recipe: Recipe;
  version: RecipeVersion;
  branch: BranchCosts;
  past: boolean;
}) {
  const now = recipeCost(version.lines, branch.unitCosts);
  const then = version.costWhenApproved?.find((entry) => entry.branchId === branch.branchId);
  const divisor = recipe.kind === "batch" ? version.outputBase : version.servings;
  const each = now.food !== null && divisor ? now.food / divisor : null;
  const show = (value: number | null) =>
    value === null
      ? "Not available"
      : recipe.kind === "batch" && recipe.outputBaseUnit
        ? unitCost(value, recipe.outputBaseUnit)
        : pesoExact(value);
  const per = recipe.kind === "batch" ? "Cost of the finished item" : "Food cost per serving";
  const hasPackaging = version.lines.some((line) => line.isPackaging);
  return (
    <div>
      {branch.label && <h3 className="mb-2 text-sm font-semibold">{branch.label}</h3>}
      <Facts
        facts={[
          !past && {
            label: "Ingredients, whole recipe",
            value: now.food === null ? "Not available" : pesoExact(now.food),
          },
          !past && { label: `${per}, today`, value: show(each) },
          then !== undefined && { label: `${per}, when approved`, value: show(then.food) },
          !past &&
            hasPackaging && {
              label: "Packaging, takeout",
              value:
                now.packagingTakeout === null ? "Not available" : pesoExact(now.packagingTakeout),
            },
        ]}
      />
      {!past && now.missing.length > 0 && (
        <p className="mt-3 text-sm font-medium text-destructive">
          Cost missing: {now.missing.join(", ")}. Record it in Inventory to complete the cost.
        </p>
      )}
    </div>
  );
}

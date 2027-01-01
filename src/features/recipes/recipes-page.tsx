import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { FilterSelect } from "@/components/shared/filter-select";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { RecordStatus } from "@/components/shared/record-status";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { RecordLink } from "@/features/purchasing/record-link";
import { formatDateTime } from "@/lib/dates";
import { exactQuantity } from "@/lib/format";
import { recipesQuery, type RecipeSummary } from "./recipes-service";
import { recipeLook } from "./statuses";

export interface RecipeSearch {
  q?: string;
  kind?: string;
  restaurant?: string;
}

export function yieldText(recipe: RecipeSummary): string | null {
  const now = recipe.current;
  if (!now) return null;
  if (now.outputQuantity && now.outputUnit) {
    return `One batch makes ${exactQuantity(now.outputQuantity, now.outputUnit)}`;
  }
  if (!now.servings || !now.servingSize || !now.servingUnit) return null;
  const size = exactQuantity(now.servingSize, now.servingUnit);
  return now.servings === 1 ? `1 serving of ${size}` : `${now.servings} servings of ${size}`;
}

export function RecipesPage({
  search,
  onSearchChange,
}: {
  search: RecipeSearch;
  onSearchChange: (search: RecipeSearch) => void;
}) {
  const { access, can } = useAccess();
  const { data: recipes } = useSuspenseQuery(recipesQuery);
  const restaurants = new Map(
    access.branches.map((branch) => [branch.restaurantId, branch.restaurantName]),
  );
  function update(next: { [Key in keyof RecipeSearch]: string | undefined }) {
    onSearchChange(
      Object.fromEntries(
        Object.entries({ ...search, ...next }).filter(([, value]) => value && value !== "all"),
      ),
    );
  }
  const text = (search.q ?? "").trim().toLowerCase();
  const shown = recipes.filter(
    (recipe) =>
      (!search.kind || recipe.kind === search.kind) &&
      (!search.restaurant || recipe.restaurantId === search.restaurant) &&
      (!text ||
        `${recipe.subject} ${recipe.reference} ${recipe.current?.name ?? ""}`
          .toLowerCase()
          .includes(text)),
  );

  return (
    <div className="space-y-5">
      <PageIntro
        title="Recipes"
        description="The exact ingredients and portion of every dish and prepared item."
      >
        {can("recipes.manage") && (
          <Button asChild className="h-11">
            <Link to="/recipe-management/new">
              <Plus aria-hidden="true" /> New recipe
            </Link>
          </Button>
        )}
      </PageIntro>
      <div className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
        <SearchBox value={search.q ?? ""} onChange={(q) => update({ q })} />
        <FilterSelect
          label="Makes"
          value={search.kind ?? "all"}
          onChange={(kind) => update({ kind })}
          options={[
            { value: "all", label: "Everything" },
            { value: "menu", label: "Menu items" },
            { value: "batch", label: "Prepared items" },
          ]}
        />
        {restaurants.size > 1 && (
          <FilterSelect
            label="Restaurant"
            value={search.restaurant ?? "all"}
            onChange={(restaurant) => update({ restaurant })}
            options={[
              { value: "all", label: "All restaurants" },
              ...[...restaurants].map(([value, label]) => ({ value, label })),
            ]}
          />
        )}
      </div>
      {shown.length === 0 ? (
        <EmptyNote>
          {recipes.length > 0
            ? "No recipe matches these filters."
            : can("recipes.manage")
              ? "No recipes yet. Write the first one to see what a dish really costs."
              : "No approved recipes yet."}
        </EmptyNote>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((recipe) => (
            <li key={recipe.id}>
              <RecordLink
                to="/recipe-management/recipes/$recipeId"
                params={{ recipeId: recipe.id }}
                title={recipe.subject}
                details={[
                  recipe.reference,
                  recipe.kind === "batch" ? "Prepared item" : "Menu item",
                  restaurants.size > 1 && restaurants.get(recipe.restaurantId),
                  yieldText(recipe),
                  recipe.current &&
                    `Version ${recipe.current.version}, since ${formatDateTime(recipe.current.approvedAt)}`,
                ]}
                status={
                  <span className="flex flex-wrap gap-2">
                    {recipe.current && <RecordStatus {...recipeLook("approved")} />}
                    {recipe.open && (
                      <RecordStatus
                        {...recipeLook(recipe.open.status)}
                        label={`Version ${recipe.open.version}: ${recipeLook(recipe.open.status).label.toLowerCase()}`}
                      />
                    )}
                    {!recipe.current && !recipe.open && (
                      <RecordStatus label="No approved version" tone="bad" />
                    )}
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { useState } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { saveCategory, type MenuCategory } from "./menu-service";

export function CategoryForm({
  category,
  restaurantId: fixedRestaurant,
  onSaved,
}: {
  category?: MenuCategory;
  restaurantId?: string;
  onSaved: (id: string) => void;
}) {
  const { branches } = useBranches();
  const restaurants = [
    ...new Map(branches.map((branch) => [branch.restaurantId, branch.restaurantName])),
  ].map(([value, label]) => ({ value, label }));
  const save = useRecordAction(saveCategory);
  const [id] = useState(() => category?.id ?? crypto.randomUUID());
  const [name, setName] = useState(category?.name ?? "");
  const [restaurantId, setRestaurantId] = useState(
    category?.restaurantId ??
      fixedRestaurant ??
      (restaurants.length === 1 ? restaurants[0]?.value : undefined) ??
      "",
  );
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        // This form can open from inside another form.
        event.stopPropagation();
        if (!restaurantId) return setProblem("Choose a restaurant.");
        setProblem(null);
        save
          .mutateAsync({ id, restaurantId, name, isActive: category?.isActive ?? true })
          .then(() => {
            toast.success(`${name.trim()} was saved.`);
            onSaved(id);
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      {!category && !fixedRestaurant && restaurants.length > 1 && (
        <SelectField
          label="Restaurant"
          value={restaurantId}
          onChange={setRestaurantId}
          options={restaurants}
          placeholder="Choose a restaurant"
        />
      )}
      <FormField
        label="Category name"
        hint="Examples: Silog meals, Drinks, Desserts."
        required
        maxLength={40}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

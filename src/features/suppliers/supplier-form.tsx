import { useSuspenseQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import { ingredientsQuery } from "@/features/inventory/inventory-service";
import { useBranches } from "@/features/inventory/use-branches";
import { useRecordAction } from "@/lib/database";
import { saveSupplier, type Supplier } from "./suppliers-service";

interface SupplierFormProps {
  /** Leave out to add a new one. */
  supplier?: Supplier;
  onSaved: (name: string) => void;
}

export function SupplierForm({ supplier, onSaved }: SupplierFormProps) {
  const { branches } = useBranches();
  const { data: ingredients } = useSuspenseQuery(ingredientsQuery);
  const save = useRecordAction(saveSupplier);
  const restaurants = [
    ...new Map(branches.map((branch) => [branch.restaurantId, branch.restaurantName])),
  ].map(([value, label]) => ({ value, label }));

  const [id] = useState(() => supplier?.id ?? crypto.randomUUID());
  const [restaurantId, setRestaurantId] = useState(
    supplier?.restaurantId ?? (restaurants.length === 1 ? restaurants[0]?.value : undefined) ?? "",
  );
  const [name, setName] = useState(supplier?.name ?? "");
  const [contactPerson, setContactPerson] = useState(supplier?.contactPerson ?? "");
  const [phone, setPhone] = useState(supplier?.phone ?? "");
  const [address, setAddress] = useState(supplier?.address ?? "");
  const [terms, setTerms] = useState(String(supplier?.paymentTermsDays ?? 0));
  const [productIds, setProductIds] = useState(() =>
    (supplier?.products ?? []).map((item) => item.id),
  );
  const [problem, setProblem] = useState<string | null>(null);

  const own = ingredients.filter((item) => item.restaurantId === restaurantId);
  const products = own.filter((item) => productIds.includes(item.id));
  const others = own.filter((item) => item.isActive && !productIds.includes(item.id));

  function submit() {
    setProblem(null);
    if (!restaurantId) return setProblem("Choose a restaurant.");
    save
      .mutateAsync({
        id,
        restaurantId,
        name,
        contactPerson,
        phone,
        address,
        paymentTermsDays: Number(terms),
        ingredientIds: productIds,
      })
      .then(() => onSaved(name.trim()))
      .catch((error: Error) =>
        setProblem(
          error.message.startsWith("This name")
            ? "This restaurant already has a supplier with this name."
            : error.message,
        ),
      );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {!supplier && restaurants.length > 1 && (
        <SelectField
          label="Restaurant"
          value={restaurantId}
          onChange={(next) => {
            setRestaurantId(next);
            setProductIds([]);
          }}
          options={restaurants}
          placeholder="Choose a restaurant"
        />
      )}
      <FormField
        label="Supplier or business name"
        required
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="Contact person"
          maxLength={80}
          value={contactPerson}
          onChange={(event) => setContactPerson(event.target.value)}
        />
        <FormField
          label="Contact number"
          type="tel"
          maxLength={40}
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
        />
      </div>
      <FormField
        label="Address"
        maxLength={200}
        value={address}
        onChange={(event) => setAddress(event.target.value)}
      />
      <FormField
        label="Days to pay"
        type="number"
        inputMode="numeric"
        min={0}
        max={365}
        step={1}
        required
        hint="0 means cash on delivery."
        value={terms}
        onChange={(event) => setTerms(event.target.value)}
      />
      {restaurantId && (
        <div className="space-y-2">
          <IngredientPicker
            label="Products supplied"
            value={null}
            onChange={(next) => next && setProductIds([...productIds, next])}
            options={others}
          />
          {products.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {products.map((item) => (
                <li key={item.id}>
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => setProductIds(productIds.filter((other) => other !== item.id))}
                  >
                    {item.name} <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

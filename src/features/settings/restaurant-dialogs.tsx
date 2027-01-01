import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useSaveRestaurant,
  type Branch,
  type Restaurant,
  type RestaurantChange,
} from "./restaurants-service";

interface FormDialogProps {
  trigger: ReactNode;
  title: string;
  /** Builds the change from the filled-in form. */
  toChange: (form: FormData) => RestaurantChange;
  savedMessage: string;
  children: ReactNode;
}

function FormDialog({ trigger, title, toChange, savedMessage, children }: FormDialogProps) {
  const [open, setOpen] = useState(false);
  const save = useSaveRestaurant();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        save.reset();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="max-h-svh overflow-y-auto bg-card sm:max-w-md"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(toChange(new FormData(event.currentTarget)), {
              onSuccess: () => {
                toast.success(savedMessage);
                setOpen(false);
              },
            });
          }}
        >
          {children}
          <FormError message={save.error?.message ?? null} />
          <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function AddRestaurantDialog({ trigger }: { trigger: ReactNode }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Add restaurant"
      savedMessage="Restaurant added."
      toChange={(form) => ({
        type: "add-restaurant",
        name: text(form, "name"),
        branchName: text(form, "branch"),
        address: text(form, "address"),
      })}
    >
      <FormField label="Restaurant name" name="name" required maxLength={80} />
      <FormField
        label="First branch"
        name="branch"
        required
        maxLength={80}
        defaultValue="Main Branch"
      />
      <FormField label="Branch address (optional)" name="address" maxLength={200} />
    </FormDialog>
  );
}

export function EditRestaurantDialog({
  restaurant,
  trigger,
}: {
  restaurant: Restaurant;
  trigger: ReactNode;
}) {
  const settings = restaurant.restaurant_settings;
  const [tax, setTax] = useState(settings?.tax_registration ?? "non-vat");
  return (
    <FormDialog
      trigger={trigger}
      title={`Edit ${restaurant.name}`}
      savedMessage="Restaurant saved."
      toChange={(form) => ({
        type: "edit-restaurant",
        id: restaurant.id,
        name: text(form, "name"),
        settings: {
          tax_registration: tax,
          vat_rate_pct:
            tax === "vat" ? Number(text(form, "vatRate")) : (settings?.vat_rate_pct ?? 12),
          target_food_cost_pct: Number(text(form, "foodCost")),
          wastage_limit_pct: Number(text(form, "wastage")),
        },
      })}
    >
      <FormField
        label="Restaurant name"
        name="name"
        required
        maxLength={80}
        defaultValue={restaurant.name}
      />
      <div className="space-y-1.5">
        <Label id="tax-label">Tax registration</Label>
        <Select value={tax} onValueChange={(value) => setTax(value === "vat" ? "vat" : "non-vat")}>
          <SelectTrigger className="h-11 text-base" aria-labelledby="tax-label">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="non-vat" className="py-2.5">
              Non-VAT
            </SelectItem>
            <SelectItem value="vat" className="py-2.5">
              VAT-registered
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      {tax === "vat" && (
        <FormField
          label="VAT rate (%)"
          hint="Menu prices are treated as already including VAT."
          name="vatRate"
          type="number"
          inputMode="decimal"
          min={0}
          max={100}
          step={0.01}
          required
          defaultValue={settings?.vat_rate_pct ?? 12}
        />
      )}
      <FormField
        label="Target food cost (%)"
        name="foodCost"
        type="number"
        inputMode="decimal"
        min={1}
        max={100}
        step={0.01}
        required
        defaultValue={settings?.target_food_cost_pct ?? 32}
      />
      <FormField
        label="Wastage limit (% of net sales)"
        name="wastage"
        type="number"
        inputMode="decimal"
        min={0}
        max={100}
        step={0.01}
        required
        defaultValue={settings?.wastage_limit_pct ?? 2}
      />
    </FormDialog>
  );
}

/** Adds a branch, or edits one when `branch` is given. */
export function BranchDialog({
  restaurant,
  branch,
  trigger,
}: {
  restaurant: Restaurant;
  branch?: Branch;
  trigger: ReactNode;
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={branch ? `Edit ${branch.name}` : `Add a branch to ${restaurant.name}`}
      savedMessage={branch ? "Branch saved." : "Branch added."}
      toChange={(form) => {
        const details = { name: text(form, "name"), address: text(form, "address") };
        return branch
          ? { type: "edit-branch", id: branch.id, ...details }
          : { type: "add-branch", restaurantId: restaurant.id, ...details };
      }}
    >
      <FormField
        label="Branch name"
        name="name"
        required
        maxLength={80}
        defaultValue={branch?.name}
      />
      <FormField
        label="Address (optional)"
        name="address"
        maxLength={200}
        defaultValue={branch?.address ?? ""}
      />
    </FormDialog>
  );
}

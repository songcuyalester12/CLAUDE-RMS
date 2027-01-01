import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { SearchBox } from "@/components/shared/search-box";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { pesoExact } from "@/lib/format";
import { dishName, mergeOrders, type Delivery, type Order, type SellableSize } from "./pos-service";

const quickNotes = ["No onions", "Extra spicy", "Not spicy", "Less salt", "Serve later"];

/** What the cook should know about these servings. */
export function NoteDialog({
  name,
  note,
  onSave,
}: {
  name: string;
  note: string;
  onSave: (note: string) => void;
}) {
  return (
    <FormDialog
      title={`Note for ${name}`}
      trigger={
        <Button variant="outline" className="h-11 bg-card" aria-label={`Note for ${name}`}>
          Note
        </Button>
      }
    >
      {(close) => (
        <NoteForm
          note={note}
          onSave={(next) => {
            onSave(next);
            close();
          }}
        />
      )}
    </FormDialog>
  );
}

function NoteForm({ note, onSave }: { note: string; onSave: (note: string) => void }) {
  const [text, setText] = useState(note);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text.trim());
      }}
    >
      <FormField
        label="Note for the kitchen"
        value={text}
        maxLength={100}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {quickNotes.map((option) => (
          <Button
            key={option}
            type="button"
            variant="outline"
            className="h-11 bg-card"
            onClick={() => setText(text ? `${text}, ${option}` : option)}
          >
            {option}
          </Button>
        ))}
      </div>
      <Button type="submit" className="h-11 w-full">
        Save note
      </Button>
    </form>
  );
}

/** Something added to one serving, such as extra rice. */
export function ExtraDialog({
  name,
  dishes,
  onPick,
}: {
  name: string;
  dishes: readonly SellableSize[];
  onPick: (dish: SellableSize) => void;
}) {
  return (
    <FormDialog
      title={`Extra for ${name}`}
      description="Charged at its own menu price."
      trigger={
        <Button variant="outline" className="h-11 bg-card" aria-label={`Extra for ${name}`}>
          Extra
        </Button>
      }
    >
      {(close) => (
        <ExtraList
          dishes={dishes}
          onPick={(dish) => {
            onPick(dish);
            close();
          }}
        />
      )}
    </FormDialog>
  );
}

function ExtraList({
  dishes,
  onPick,
}: {
  dishes: readonly SellableSize[];
  onPick: (dish: SellableSize) => void;
}) {
  const [search, setSearch] = useState("");
  const addOns = dishes.filter((dish) => dish.kind === "add_on");
  const typed = search.trim().toLowerCase();
  // Dishes marked as add-ons are offered first; anything else is found by typing its name.
  const shown = typed
    ? dishes.filter((dish) => dishName(dish).toLowerCase().includes(typed))
    : addOns;
  return (
    <div className="space-y-3">
      <SearchBox placeholder="Type to find, e.g. rice" value={search} onChange={setSearch} />
      <ul className="max-h-72 divide-y overflow-y-auto">
        {shown.slice(0, 30).map((dish) => (
          <li key={dish.sizeId}>
            <button
              type="button"
              className="flex min-h-12 w-full items-center justify-between gap-3 text-left hover:bg-muted disabled:opacity-50"
              disabled={dish.soldOut}
              onClick={() => onPick(dish)}
            >
              <span>{dishName(dish)}</span>
              <span className="text-sm text-muted-foreground">
                {dish.soldOut ? "Sold out" : pesoExact(dish.price)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Puts this order's dishes on another open order, when groups sit together. */
export function MergeDialog({
  order,
  others,
  disabled,
  onMerged,
}: {
  order: Order;
  others: { id: string; label: string }[];
  disabled: boolean;
  onMerged: (id: string) => void;
}) {
  if (others.length === 0) return null;
  return (
    <FormDialog
      title="Merge with another order"
      description="All dishes move to the order you choose, and this one closes."
      trigger={
        <Button variant="outline" className="h-11 w-full bg-card" disabled={disabled}>
          Merge tables
        </Button>
      }
    >
      {(close) => <MergeForm order={order} others={others} close={close} onMerged={onMerged} />}
    </FormDialog>
  );
}

function MergeForm({
  order,
  others,
  close,
  onMerged,
}: {
  order: Order;
  others: { id: string; label: string }[];
  close: () => void;
  onMerged: (id: string) => void;
}) {
  const merge = useRecordAction(mergeOrders);
  const [into, setInto] = useState(others[0]!.id);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        merge
          .mutateAsync({ from: order.id, into })
          .then(() => {
            toast.success("Orders merged.");
            close();
            onMerged(into);
          })
          .catch((error: Error) => setProblem(error.message));
      }}
    >
      <SelectField
        label="Move dishes to"
        value={into}
        options={others.map((other) => ({ value: other.id, label: other.label }))}
        onChange={setInto}
      />
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={merge.isPending}>
        Merge
      </Button>
    </form>
  );
}

/** Where a delivery goes. */
export function DeliveryFields({
  value,
  disabled,
  onChange,
}: {
  value: Delivery;
  disabled: boolean;
  onChange: (value: Delivery) => void;
}) {
  const field = (key: keyof Delivery, label: string, maxLength: number) => (
    <FormField
      label={label}
      value={value[key]}
      maxLength={maxLength}
      disabled={disabled}
      onChange={(event) => onChange({ ...value, [key]: event.target.value })}
    />
  );
  return (
    <div className="space-y-3">
      {field("name", "Customer name", 80)}
      {field("phone", "Phone number", 30)}
      {field("address", "Address", 250)}
      {field("rider", "Rider (optional)", 80)}
    </div>
  );
}

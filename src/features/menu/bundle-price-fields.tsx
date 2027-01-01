import { useState } from "react";

import { FormField } from "@/components/shared/form-field";
import { pesoExact } from "@/lib/format";
import { priceLess } from "./bundle-price";

/** Set a bundle's price by typing a discount from its normal total. */
export function BundlePriceFields({
  normal,
  price,
  onPrice,
}: {
  normal: number | null;
  price: string;
  onPrice: (price: string) => void;
}) {
  // What is being typed is shown as typed; the other box follows the price.
  const [typed, setTyped] = useState<{ field: "percent" | "amount"; text: string } | null>(null);
  if (normal === null) {
    return (
      <p className="text-sm text-muted-foreground">
        The normal total appears when every dish in the bundle has a price.
      </p>
    );
  }
  const off = Number(price) > 0 ? normal - Number(price) : 0;
  const shown = {
    percent: off > 0 ? String(Math.round((off / normal) * 1000) / 10) : "",
    amount: off > 0 ? String(Math.round(off * 100) / 100) : "",
  };
  const field = (name: "percent" | "amount", label: string) => (
    <FormField
      label={label}
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      value={typed?.field === name ? typed.text : shown[name]}
      onBlur={() => setTyped(null)}
      onChange={(event) => {
        const text = event.target.value;
        setTyped({ field: name, text });
        const value = Number(text);
        if (value >= 0) {
          const next = priceLess[name](normal, value);
          if (next > 0) onPrice(String(next));
        }
      }}
    />
  );
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="text-sm">
        Normal total <strong>{pesoExact(normal)}</strong>
        {off > 0 && `, customer saves ${pesoExact(off)}`}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {field("percent", "Discount %")}
        {field("amount", "Discount ₱")}
      </div>
    </div>
  );
}

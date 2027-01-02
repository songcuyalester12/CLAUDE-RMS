import { useId } from "react";

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface SelectFieldProps<Value extends string> {
  label: string;
  value: Value | "";
  onChange: (value: Value) => void;
  options: readonly { value: Value; label: string }[];
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
  /** Keeps the label for screen readers only, where space is tight. */
  hideLabel?: boolean;
}

/** A labelled dropdown inside a form, sized for touch. */
export function SelectField<Value extends string>({
  label,
  value,
  onChange,
  options,
  placeholder = "Choose",
  hint,
  disabled = false,
  hideLabel = false,
}: SelectFieldProps<Value>) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1.5">
      <Label id={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </Label>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          const option = options.find((item) => item.value === next);
          if (option) onChange(option.value);
        }}
      >
        <SelectTrigger className="h-11 bg-card text-base" aria-labelledby={id}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} className="py-2.5">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

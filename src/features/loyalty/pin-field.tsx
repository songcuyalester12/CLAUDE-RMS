import { FormField } from "@/components/shared/form-field";

/** Four numbers, hidden as they are typed. */
export function PinField({
  label,
  value,
  onChange,
  fresh,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** A new PIN, so the phone does not fill in a saved password. */
  fresh?: boolean;
}) {
  return (
    <FormField
      label={label}
      type="password"
      inputMode="numeric"
      autoComplete={fresh ? "new-password" : "current-password"}
      pattern="[0-9]{4}"
      maxLength={4}
      required
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, ""))}
    />
  );
}

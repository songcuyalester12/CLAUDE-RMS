import { useId, type ComponentProps } from "react";

import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface TextAreaFieldProps extends Omit<ComponentProps<typeof Textarea>, "id"> {
  label: string;
}

export function TextAreaField({ label, ...props }: TextAreaFieldProps) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} className="min-h-20 bg-card text-base" maxLength={480} {...props} />
    </div>
  );
}

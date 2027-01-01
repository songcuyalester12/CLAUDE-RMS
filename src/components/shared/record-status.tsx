import { Badge } from "@/components/ui/badge";

const tones = {
  waiting: "border-warning text-warning",
  good: "border-success text-success",
  bad: "border-destructive text-destructive",
} as const;

export interface StatusLook {
  label: string;
  tone?: keyof typeof tones;
}

/** The status of a record, such as "Waiting for approval". Always in words, never by color alone. */
export function RecordStatus({ label, tone }: StatusLook) {
  return (
    <Badge variant={tone ? "outline" : "secondary"} className={tone && tones[tone]}>
      {label}
    </Badge>
  );
}

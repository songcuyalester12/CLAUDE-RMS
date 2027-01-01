import { ArrowDown, ArrowUp } from "lucide-react";

import { percent } from "@/lib/format";
import { cn } from "@/lib/utils";

interface ChangeNoteProps {
  value: number | null;
  comparedWith: string;
  /** "panel" is for the charcoal box, where green and red would be hard to read. */
  tone: "higher-is-good" | "lower-is-good" | "panel";
}

export function ChangeNote({ value, comparedWith, tone }: ChangeNoteProps) {
  if (value === null) {
    return <p className="text-sm text-muted-foreground">No earlier period to compare with</p>;
  }
  if (Math.abs(value) < 0.05) {
    return (
      <p className={cn("text-sm", tone === "panel" ? "text-panel-muted" : "text-muted-foreground")}>
        No change {comparedWith}
      </p>
    );
  }
  const up = value > 0;
  const good = tone === "higher-is-good" ? up : !up;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <p className={cn("text-sm", tone === "panel" ? "text-panel-muted" : "text-muted-foreground")}>
      <span
        className={cn(
          "mr-1 font-semibold",
          tone === "panel" ? "text-panel-foreground" : good ? "text-success" : "text-destructive",
        )}
      >
        <Icon className="mr-0.5 inline size-3.5 align-[-0.125em]" aria-hidden="true" />
        <span className="sr-only">{up ? "Up" : "Down"}</span>
        {percent(Math.abs(value))}
      </span>
      {comparedWith}
    </p>
  );
}

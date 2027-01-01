import type { StatusLook } from "@/components/shared/record-status";
import { exactQuantity, percent } from "@/lib/format";
import type { BatchIssue, BatchStatus, PortionAlert, RecipeStatus } from "./recipes-service";

const recipeLooks: Record<RecipeStatus, StatusLook> = {
  draft: { label: "Draft" },
  pending: { label: "Waiting for approval", tone: "waiting" },
  approved: { label: "In use", tone: "good" },
  replaced: { label: "Replaced" },
  rejected: { label: "Rejected", tone: "bad" },
  cancelled: { label: "Discarded" },
};
export function recipeLook(status: RecipeStatus): StatusLook {
  return recipeLooks[status];
}

const batchLooks: Record<BatchStatus, StatusLook> = {
  pending: { label: "Waiting for approval", tone: "waiting" },
  posted: { label: "Added to stock", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  reversed: { label: "Reversed", tone: "bad" },
};
export function batchLook(status: BatchStatus): StatusLook {
  return batchLooks[status];
}

export function yieldPct(actual: number, expected: number): number {
  return expected > 0 ? (actual / expected) * 100 : 0;
}

/** One difference from the recipe in a sentence. */
export function batchIssueText(issue: BatchIssue): string {
  const actual = exactQuantity(issue.actual, issue.unit);
  const expected = exactQuantity(issue.expected, issue.unit);
  return issue.code === "yield"
    ? `Made ${actual} instead of the expected ${expected}.`
    : `${issue.item}: used ${actual}, the recipe says ${expected}.`;
}

export function portionAlertText(alert: PortionAlert): string {
  const far = `${percent(Math.abs(alert.pct))} ${alert.pct > 0 ? "above" : "below"} the standard`;
  if (alert.kind === "far") return `${alert.name}: one portion was ${far}.`;
  const times = `${alert.times} times in the last 7 days, ${percent(alert.pct)} on average`;
  return alert.kind === "item"
    ? `${alert.name} was served too big ${times}.`
    : `${alert.name} served portions that were too big ${times}.`;
}

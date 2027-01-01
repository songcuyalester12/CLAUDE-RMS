import { Badge } from "@/components/ui/badge";
import type { CountStatus } from "./inventory-service";

const labels: Record<CountStatus | "pending", string> = {
  draft: "Counting",
  submitted: "Waiting for approval",
  pending: "Waiting for approval",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

const styles: Partial<Record<CountStatus | "pending", string>> = {
  submitted: "border-warning text-warning",
  pending: "border-warning text-warning",
  approved: "border-success text-success",
  rejected: "border-destructive text-destructive",
};

export function ReviewBadge({ status }: { status: CountStatus | "pending" }) {
  return (
    <Badge variant={styles[status] ? "outline" : "secondary"} className={styles[status]}>
      {labels[status]}
    </Badge>
  );
}

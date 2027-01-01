import type { StatusLook } from "@/components/shared/record-status";

const looks: Record<string, StatusLook> = {
  pending: { label: "Waiting for approval", tone: "waiting" },
  posted: { label: "Added to stock", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  reversed: { label: "Reversed", tone: "bad" },
};

export function deliveryLook(status: string): StatusLook {
  return looks[status] ?? { label: status };
}

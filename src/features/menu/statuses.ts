import type { StatusLook } from "@/components/shared/record-status";
import { menuStatusName, type MenuStatus } from "@/config/menu";
import type { PriceRequest } from "./menu-service";

export function menuLook(status: MenuStatus): StatusLook {
  const label = menuStatusName(status);
  if (status === "active") return { label, tone: "good" };
  return status === "unavailable" ? { label, tone: "waiting" } : { label };
}

const priceLooks: Record<PriceRequest["status"], StatusLook> = {
  pending: { label: "Waiting for approval", tone: "waiting" },
  approved: { label: "Approved", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  cancelled: { label: "Cancelled" },
};
export function priceLook(status: PriceRequest["status"]): StatusLook {
  return priceLooks[status];
}

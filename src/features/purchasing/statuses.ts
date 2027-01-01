import type { StatusLook } from "@/components/shared/record-status";
import { exactQuantity, pesoExact } from "@/lib/format";
import type { DeliveryIssue, OrderSummary, RequestSummary } from "./purchasing-service";

const requestLooks: Record<RequestSummary["status"], StatusLook> = {
  draft: { label: "Draft" },
  pending: { label: "Waiting for approval", tone: "waiting" },
  approved: { label: "Approved", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  cancelled: { label: "Cancelled" },
};

export function requestLook(status: RequestSummary["status"], orderReference: string | null) {
  return orderReference ? { label: `Ordered, ${orderReference}` } : requestLooks[status];
}

export function orderLook(status: OrderSummary["status"], hasDeliveries: boolean): StatusLook {
  switch (status) {
    case "pending":
      return { label: "Waiting for approval", tone: "waiting" };
    case "approved":
      return hasDeliveries
        ? { label: "Partly delivered", tone: "waiting" }
        : { label: "Waiting for delivery", tone: "good" };
    case "completed":
      return { label: "Completed" };
    case "rejected":
      return { label: "Rejected", tone: "bad" };
    case "cancelled":
      return { label: "Cancelled" };
  }
}

/** One discrepancy of a delivery in a sentence. */
export function issueText(issue: DeliveryIssue): string {
  const { item = "An item", expected, actual, unit } = issue;
  const amounts =
    expected !== undefined && actual !== undefined && unit !== undefined
      ? { expected, actual, unit }
      : null;
  switch (issue.code) {
    case "over":
      return amounts
        ? `${item}: ${exactQuantity(amounts.actual, amounts.unit)} accepted, but only ${exactQuantity(amounts.expected, amounts.unit)} ordered.`
        : `${item}: more accepted than ordered.`;
    case "short":
      return amounts
        ? `${item}: only ${exactQuantity(amounts.actual, amounts.unit)} of ${exactQuantity(amounts.expected, amounts.unit)} ordered, and no more is coming.`
        : `${item}: less than ordered.`;
    case "rejected":
      return amounts
        ? `${item}: ${exactQuantity(amounts.actual, amounts.unit)} of ${exactQuantity(amounts.expected, amounts.unit)} delivered was rejected.`
        : `${item}: part of it was rejected.`;
    case "price":
      return amounts
        ? `${item}: costs ${pesoExact(amounts.actual)} per ${amounts.unit} instead of ${pesoExact(amounts.expected)} after discount and tax.`
        : `${item}: the price differs from the order.`;
    case "same_person":
      return "The same person ordered and received it.";
    case "tax":
      return "VAT was entered differently from the order.";
    case "no_photo":
      return "There is no photo of the invoice or delivery receipt.";
  }
}

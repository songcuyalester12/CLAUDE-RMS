/** What the kitchen screen shows, worked out from the board the database returns. */
export interface KitchenLine {
  id: string;
  name: string;
  station: "food" | "drinks";
  sentAt: string;
  ready: boolean;
  cancelled: boolean;
  cancelAsked: boolean;
  /** The dishes inside a bundle. */
  parts: string[];
  note?: string | null;
  /** The dish this extra goes with. */
  forDish?: string | null;
}

export interface Ticket {
  orderId: string;
  reference: string;
  orderType: "dine_in" | "takeout" | "delivery";
  tableNo: string | null;
  /** The cashier's note on the whole order. */
  note?: string | null;
  lines: KitchenLine[];
}

export type Station = "all" | "food" | "drinks";

export function ticketsFor(tickets: readonly Ticket[], station: Station): Ticket[] {
  return tickets
    .map((ticket) => ({
      ...ticket,
      lines: ticket.lines.filter((line) => station === "all" || line.station === station),
    }))
    .filter((ticket) => ticket.lines.some((line) => !line.ready));
}

/** Dishes waiting to be made that the screen has not announced yet. */
export function newDishes(tickets: readonly Ticket[], seen: ReadonlySet<string>): string[] {
  return tickets
    .flatMap((ticket) => ticket.lines)
    .filter((line) => !line.ready && !line.cancelled && !seen.has(line.id))
    .map((line) => line.id);
}

export function minutesSince(at: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
}

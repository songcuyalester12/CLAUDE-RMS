/** Which dishes on the Kitchen Screen still need paper. */
import type { KitchenLine, Ticket } from "@/features/kitchen/tickets";

/** What has been dealt with on this device, by serving. */
export type Printed = Record<string, "made" | "cancelled">;

export interface Job {
  kind: "new" | "cancel";
  ticket: Ticket;
  lines: KitchenLine[];
}

/** Old entries are dropped so the list does not grow for ever. */
const KEEP = 2000;

export function markPrinted(printed: Printed, lines: readonly KitchenLine[]): Printed {
  const next = { ...printed };
  for (const line of lines) next[line.id] = line.cancelled ? "cancelled" : "made";
  return Object.fromEntries(Object.entries(next).slice(-KEEP));
}

/** `printed` is null the first time: what is already waiting is not printed. */
export function kitchenJobs(
  tickets: readonly Ticket[],
  printed: Printed | null,
): { jobs: Job[]; printed: Printed } {
  const all = tickets.flatMap((ticket) => ticket.lines);
  if (!printed) return { jobs: [], printed: markPrinted({}, all) };
  const jobs: Job[] = [];
  // Nothing to print for a dish finished or cancelled before it reached paper.
  const silent: KitchenLine[] = [];
  for (const ticket of tickets) {
    const fresh: KitchenLine[] = [];
    const stop: KitchenLine[] = [];
    for (const line of ticket.lines) {
      const done = printed[line.id];
      if (line.cancelled) {
        if (done === "made" && !line.ready) stop.push(line);
        else if (done !== "cancelled") silent.push(line);
      } else if (!done) (line.ready ? silent : fresh).push(line);
    }
    if (fresh.length) jobs.push({ kind: "new", ticket, lines: fresh });
    if (stop.length) jobs.push({ kind: "cancel", ticket, lines: stop });
  }
  return { jobs, printed: markPrinted(printed, [...silent, ...jobs.flatMap((job) => job.lines)]) };
}

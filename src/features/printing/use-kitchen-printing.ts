/** Prints a slip by itself for each dish that reaches the Kitchen Screen. */
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import type { Ticket } from "@/features/kitchen/tickets";
import { kitchenJobs, markPrinted, type Printed } from "./kitchen-queue";
import { print, usePrinter } from "./printer";
import { cancelSlip, kitchenSlip } from "./slips";

function read(key: string): Printed | null {
  try {
    const stored = localStorage.getItem(key);
    return stored ? (JSON.parse(stored) as Printed) : null;
  } catch {
    return null;
  }
}
function write(key: string, printed: Printed) {
  try {
    localStorage.setItem(key, JSON.stringify(printed));
  } catch {
    // Without storage the memory copy still stops repeats until the page is closed.
  }
}

/**
 * `all` is the whole board and `shown` what this screen's station makes.
 * `checkedAt` changes on every fresh look, so a slip that failed is tried again.
 */
export function useKitchenPrinting(input: {
  branchId: string;
  all: readonly Ticket[] | undefined;
  shown: readonly Ticket[];
  checkedAt: number;
  place: (ticket: Ticket) => string;
}) {
  const { connected } = usePrinter();
  const memory = useRef(new Map<string, Printed>());
  const busy = useRef(false);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    const { branchId, all, shown, place } = latest.current;
    if (!connected || !all || busy.current) return;
    const key = `rrms-kitchen-printed-${branchId}`;
    const keep = (printed: Printed) => {
      memory.current.set(key, printed);
      write(key, printed);
    };
    let printed = memory.current.get(key) ?? read(key);
    if (!printed) return keep(kitchenJobs(all, null).printed);
    const { jobs } = kitchenJobs(shown, printed);
    busy.current = true;
    void (async () => {
      for (const job of jobs) {
        const slip = job.kind === "new" ? kitchenSlip : cancelSlip;
        await print(
          slip(place(job.ticket), job.ticket.reference, job.lines, new Date(), job.ticket.note),
        );
        printed = markPrinted(printed!, job.lines);
        keep(printed);
      }
      // Dishes that never needed paper.
      keep(kitchenJobs(shown, printed).printed);
    })()
      .catch((error: Error) => toast.error(error.message))
      .finally(() => {
        busy.current = false;
      });
  }, [connected, input.checkedAt, input.branchId]);
}

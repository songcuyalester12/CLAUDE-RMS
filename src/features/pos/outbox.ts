/** Sales taken without internet, kept on this tablet until the database has them. */
import { useSyncExternalStore } from "react";

import type { Applied } from "./offline-price";

const STORE = "kahapsay-outbox-v1";

export interface SaleLine {
  id: string;
  size_id: string;
  name: string;
  price: number;
  regular_price: number | null;
  amount: number;
  vat: number;
  applied: Applied;
  cardholder: { name: string; id_number: string; kind: "senior" | "pwd" } | null;
  note: string | null;
  parent_id: string | null;
  picks: { choice_id: string; size_id: string }[];
  /** Missing on sales kept before dishes had choices. */
  options?: string[];
  /** The flavors chosen, and what is inside a bundle, for the slips. */
  choices: string[];
  parts: string[];
}

export interface Sale {
  id: string;
  /** The number on the paper until the database gives the real one. */
  ref: string;
  at: string;
  branchId: string;
  orderType: "dine_in" | "takeout";
  tableNo: string;
  note: string;
  lines: SaleLine[];
  service: number;
  vat: number;
  discount: number;
  total: number;
  method: "cash" | "gcash";
  received: number | null;
  reference: string | null;
  /** Why the database refused it the last time. */
  problem?: string | undefined;
}
export type SaleDraft = Omit<Sale, "ref" | "problem">;

export interface Outbox {
  next: number;
  sales: Sale[];
}

const empty: Outbox = { next: 1, sales: [] };
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: Outbox } = { raw: null, value: empty };

export function readOutbox(): Outbox {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORE);
    if (raw === cache.raw) return cache.value;
    cache = { raw, value: raw ? (JSON.parse(raw) as Outbox) : empty };
  } catch {
    return empty;
  }
  return cache.value;
}

function write(outbox: Outbox) {
  localStorage.setItem(STORE, JSON.stringify(outbox));
  listeners.forEach((tell) => tell());
}

export function addSale(draft: SaleDraft): Sale {
  const outbox = readOutbox();
  const sale = { ...draft, ref: `OFF-${String(outbox.next).padStart(3, "0")}` };
  try {
    write({ next: outbox.next + 1, sales: [...outbox.sales, sale] });
  } catch {
    throw new Error("This tablet could not save the sale. Write it down and record it later.");
  }
  return sale;
}

const change = (next: (sales: Sale[]) => Sale[]) => {
  const outbox = readOutbox();
  write({ ...outbox, sales: next(outbox.sales) });
};

/** For a sale the database will never take. The money must be recorded another way. */
export const removeSale = (id: string) => change((sales) => sales.filter((sale) => sale.id !== id));

export type Refusal = { message: string; offline: boolean } | null;

let sending: Promise<number> | null = null;

/** Sends the oldest first. Returns how many the database took. */
export function uploadOutbox(send: (sale: Sale) => Promise<Refusal>): Promise<number> {
  sending ??= (async () => {
    let sent = 0;
    for (const sale of readOutbox().sales) {
      const refusal = await send(sale).catch((error: Error) => ({
        message: error.message,
        offline: true,
      }));
      // Without internet there is no point in trying the rest now.
      if (refusal?.offline) break;
      if (refusal) {
        change((sales) =>
          sales.map((other) =>
            other.id === sale.id ? { ...other, problem: refusal.message } : other,
          ),
        );
      } else {
        sent += 1;
        change((sales) => sales.filter((other) => other.id !== sale.id));
      }
    }
    return sent;
  })().finally(() => {
    sending = null;
  });
  return sending;
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  window.addEventListener("storage", tell);
  return () => {
    listeners.delete(tell);
    window.removeEventListener("storage", tell);
  };
}

export const useOutbox = () => useSyncExternalStore(subscribe, readOutbox, () => empty);

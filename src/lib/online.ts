/** Whether the internet really works. Wi-Fi can be connected while the internet is down. */
import { useSyncExternalStore } from "react";

let online = true;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

async function check() {
  let next = navigator.onLine;
  if (next) {
    try {
      // Any answer at all means the database server can be reached.
      await fetch(`${import.meta.env["VITE_SUPABASE_URL"]}/auth/v1/health`, {
        mode: "no-cors",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      next = false;
    }
  }
  if (next !== online) {
    online = next;
    listeners.forEach((tell) => tell());
  }
}

const now = () => void check();
/** Looks again straight away, for when something has just failed. */
export const checkOnline = now;

function subscribe(tell: () => void) {
  listeners.add(tell);
  if (listeners.size === 1) {
    window.addEventListener("online", now);
    window.addEventListener("offline", now);
    timer = setInterval(now, 15_000);
    now();
  }
  return () => {
    listeners.delete(tell);
    if (listeners.size > 0) return;
    window.removeEventListener("online", now);
    window.removeEventListener("offline", now);
    clearInterval(timer);
  };
}

export const useOnline = () =>
  useSyncExternalStore(
    subscribe,
    () => online,
    () => true,
  );

import { useEffect, useRef, useState } from "react";

import { newDishes, type Ticket } from "./tickets";

/** Beeps when a dish arrives. Browsers only allow sound after a tap, hence `turnOn`. */
export function useChime(tickets: readonly Ticket[] | undefined) {
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const [on, setOn] = useState(false);

  function beep() {
    const context = audio.current;
    if (!context) return;
    void context.resume();
    for (const start of [0, 0.25]) {
      const tone = context.createOscillator();
      tone.frequency.value = 880;
      tone.connect(context.destination);
      tone.start(context.currentTime + start);
      tone.stop(context.currentTime + start + 0.18);
    }
  }

  useEffect(() => {
    if (!tickets) return;
    // What is already waiting when the screen opens is not news.
    const fresh = seen.current ? newDishes(tickets, seen.current) : [];
    seen.current = new Set([
      ...(seen.current ?? []),
      ...tickets.flatMap((ticket) => ticket.lines.map((line) => line.id)),
    ]);
    if (fresh.length > 0) beep();
  }, [tickets]);

  return {
    on,
    turnOn() {
      audio.current ??= new AudioContext();
      setOn(true);
      beep();
    },
  };
}

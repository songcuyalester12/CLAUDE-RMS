/** Prints a slip through the browser when no thermal printer is connected. */
import { createPortal } from "react-dom";

import type { Row } from "./escpos";

export function printBrowserSlip() {
  // Only this slip goes on the paper, not a report that is also on the page.
  document.body.dataset["print"] = "count";
  window.addEventListener("afterprint", () => delete document.body.dataset["print"], {
    once: true,
  });
  window.print();
}

/** Hidden on screen. Keep one on the page at a time. */
export function BrowserSlip({ rows }: { rows: readonly Row[] }) {
  return createPortal(
    <div className="print-slip count-slip">
      {rows.map((row, index) =>
        row === "rule" ? (
          <hr key={index} />
        ) : "left" in row ? (
          <p
            key={index}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: "0.5em",
              fontWeight: row.bold ? 700 : 400,
            }}
          >
            <span>{row.left}</span>
            <span>{row.right}</span>
          </p>
        ) : (
          <p
            key={index}
            style={{
              textAlign: row.center ? "center" : "left",
              fontWeight: row.bold ? 700 : 400,
              minHeight: "1.2em",
            }}
          >
            {row.text}
          </p>
        ),
      )}
    </div>,
    document.body,
  );
}

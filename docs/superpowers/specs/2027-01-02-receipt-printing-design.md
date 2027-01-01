# Bluetooth thermal printing

Approved in chat, 2027-01-02: one-tap printing from the browser to a Bluetooth printer.

## What prints
- Counter: "Print bill" (unpaid order) and "Print receipt" (paid), both marked "This is not an official receipt".
- Kitchen: a slip (table, dishes, notes, extras, bundle parts; no prices) by itself when a dish reaches the
  Kitchen Screen on a device with a printer. Only new dishes. A cancel slip when a printed dish is cancelled.
- One printer only: the counter prints the kitchen slip on Send to kitchen (setting), and any order has
  "Print kitchen slip".

## Approaches
A) Windows driver and the browser print window: simplest, a dialog every time.
B) ESC/POS from the browser over Bluetooth (chosen): one tap, Windows and Android Chrome, not iPhone.

## How
- Web Serial for classic Bluetooth (reconnects by itself), Web Bluetooth for BLE-only printers (reconnect by hand),
  because the printer model is not known yet.
- Per device, kept in the browser: 58/80 mm, header lines (address, TIN), kitchen slip on send, printed dish ids.
- Text is plain ASCII: "P" for the peso sign.
- No database change. Without a connected printer the old "Print order slip" button stays.
- A failed print is not recorded as printed, so it is tried again.
- The first time a kitchen device connects, dishes already waiting are not printed.

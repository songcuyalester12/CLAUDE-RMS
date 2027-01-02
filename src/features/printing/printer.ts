/** The Bluetooth printer connected to this device, and how it is set up. */
import { useSyncExternalStore } from "react";

import { columns, encode, type PaperWidth, type Row } from "./escpos";

// The browser's Bluetooth and serial interfaces are not in TypeScript's own list.
interface SerialPort {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}
interface Serial {
  requestPort(): Promise<SerialPort>;
  getPorts(): Promise<SerialPort[]>;
}
interface Characteristic {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithResponse(value: Uint8Array): Promise<void>;
  writeValueWithoutResponse(value: Uint8Array): Promise<void>;
}
interface BleDevice {
  gatt: {
    connected: boolean;
    connect(): Promise<unknown>;
    getPrimaryServices(): Promise<{ getCharacteristics(): Promise<Characteristic[]> }[]>;
  };
}
interface Ble {
  requestDevice(options: {
    acceptAllDevices: boolean;
    optionalServices: (number | string)[];
  }): Promise<BleDevice>;
}
const serial = () => (globalThis.navigator as unknown as { serial?: Serial } | undefined)?.serial;
const ble = () => (globalThis.navigator as unknown as { bluetooth?: Ble } | undefined)?.bluetooth;

export const canPrintDirectly = () => Boolean(serial() || ble());

/** The services cheap BLE printers commonly use to take data. */
const printServices = [
  0x18f0,
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
];

export interface PrinterSettings {
  width: PaperWidth;
  /** Lines under the restaurant's name: address, TIN. */
  details: string;
  /** With one printer only: the counter prints the kitchen's copy too. */
  kitchenOnSend: boolean;
  /** The receipt prints by itself once payment is taken. */
  receiptOnPay: boolean;
}

const defaults: PrinterSettings = {
  width: 58,
  details: "",
  kitchenOnSend: false,
  receiptOnPay: false,
};
const KEY = "rrms-printer";

function readSettings(): PrinterSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<PrinterSettings>;
    return { ...defaults, ...stored };
  } catch {
    return defaults;
  }
}

let send: ((bytes: Uint8Array) => Promise<void>) | null = null;
let state = { connected: false, settings: defaults };
const listeners = new Set<() => void>();

function change(next: Partial<typeof state>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

async function openPort(port: SerialPort) {
  // It may still be open from before a failed print.
  await port.close().catch(() => undefined);
  await port.open({ baudRate: 9600 });
  send = async (bytes) => {
    const writer = port.writable?.getWriter();
    if (!writer) throw new Error("closed");
    try {
      await writer.write(bytes);
    } finally {
      writer.releaseLock();
    }
  };
  change({ connected: true });
}

/** Classic Bluetooth printers, paired with the device first. */
export async function connectPrinter() {
  const api = serial();
  if (!api) throw new Error("This browser cannot reach a printer. Use Chrome.");
  await openPort(await api.requestPort());
}

/** For printers that only speak Bluetooth Low Energy. */
export async function connectBlePrinter() {
  const api = ble();
  if (!api) throw new Error("This browser cannot reach a printer. Use Chrome.");
  const device = await api.requestDevice({
    acceptAllDevices: true,
    optionalServices: printServices,
  });
  await device.gatt.connect();
  let target: Characteristic | undefined;
  for (const service of await device.gatt.getPrimaryServices()) {
    target ??= (await service.getCharacteristics()).find(
      (entry) => entry.properties.write || entry.properties.writeWithoutResponse,
    );
  }
  if (!target) throw new Error("This device does not take print jobs.");
  const characteristic = target;
  send = async (bytes) => {
    if (!device.gatt.connected) throw new Error("closed");
    // Small pieces: these printers drop long writes.
    for (let start = 0; start < bytes.length; start += 100) {
      const piece = bytes.slice(start, start + 100);
      if (characteristic.properties.write) await characteristic.writeValueWithResponse(piece);
      else await characteristic.writeValueWithoutResponse(piece);
    }
  };
  change({ connected: true });
}

let started = false;
/** Loads the settings and reopens a printer that was already allowed. */
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  change({ settings: readSettings() });
  void serial()
    ?.getPorts()
    .then(async ([port]) => {
      if (port) await openPort(port);
    })
    // Switched off: the Printer button connects it again.
    .catch(() => undefined);
}

export function saveSettings(next: Partial<PrinterSettings>) {
  const settings = { ...state.settings, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Kept for this visit only.
  }
  change({ settings });
}

// One job at a time, or two slips would be mixed on the paper.
let queue: Promise<unknown> = Promise.resolve();

export function print(rows: readonly Row[]): Promise<void> {
  const job = queue.then(async () => {
    try {
      if (!send) throw new Error("closed");
      await send(encode(rows, columns[state.settings.width]));
    } catch {
      send = null;
      change({ connected: false });
      throw new Error("Nothing was printed. Check that the printer is on, then connect it again.");
    }
  });
  queue = job.catch(() => undefined);
  return job;
}

const server = state;
export function usePrinter() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      start();
      return () => listeners.delete(listener);
    },
    () => state,
    () => server,
  );
}

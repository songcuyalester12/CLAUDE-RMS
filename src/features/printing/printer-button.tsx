import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  canPrintDirectly,
  connectBlePrinter,
  connectPrinter,
  print,
  saveSettings,
  usePrinter,
} from "./printer";

const failed = (error: Error) => {
  // Closing the browser's list without choosing is not a problem.
  if (error.name !== "NotFoundError") toast.error(error.message);
};

/** Connects this device's printer. `counter` adds what only the till needs. */
export function PrinterButton({ counter = false }: { counter?: boolean }) {
  const { connected } = usePrinter();
  return (
    <FormDialog
      title="Printer"
      description="Set up the Bluetooth printer for this device only."
      trigger={
        <Button variant="outline" className="h-11 bg-card px-3">
          {connected ? "Printer ✓" : "Printer"}
        </Button>
      }
    >
      {() => <Setup counter={counter} />}
    </FormDialog>
  );
}

function Setup({ counter }: { counter: boolean }) {
  const { connected, settings } = usePrinter();
  const [busy, setBusy] = useState(false);
  const run = (action: () => Promise<void>) => {
    setBusy(true);
    void action()
      .catch(failed)
      .finally(() => setBusy(false));
  };
  if (!canPrintDirectly()) {
    return (
      <p>
        This browser cannot print directly. Open KaHapsay POS in Google Chrome on Windows or
        Android. iPhone and iPad do not work.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p className="font-medium">{connected ? "Printer connected." : "No printer connected."}</p>
      <p className="text-sm text-muted-foreground">
        First turn the printer on and pair it in this device's Bluetooth settings.
      </p>
      <Button className="h-11 w-full" disabled={busy} onClick={() => run(connectPrinter)}>
        Connect printer
      </Button>
      <Button
        variant="outline"
        className="h-11 w-full"
        disabled={busy}
        onClick={() => run(connectBlePrinter)}
      >
        My printer is not in that list
      </Button>
      <SelectField
        label="Paper width"
        value={String(settings.width)}
        options={[
          { value: "58", label: "58 mm (small)" },
          { value: "80", label: "80 mm (wide)" },
        ]}
        onChange={(value) => saveSettings({ width: value === "80" ? 80 : 58 })}
      />
      {counter && (
        <>
          <div className="space-y-1">
            <Label htmlFor="printer-details">Under the restaurant name (address, TIN)</Label>
            <Textarea
              id="printer-details"
              value={settings.details}
              maxLength={200}
              onChange={(event) => saveSettings({ details: event.target.value })}
            />
          </div>
          <label className="flex items-start gap-3">
            <Checkbox
              checked={settings.receiptOnPay}
              onCheckedChange={(checked) => saveSettings({ receiptOnPay: checked === true })}
            />
            <span>Print the receipt by itself when payment is taken</span>
          </label>
          <label className="flex items-start gap-3">
            <Checkbox
              checked={settings.kitchenOnSend}
              onCheckedChange={(checked) => saveSettings({ kitchenOnSend: checked === true })}
            />
            <span>
              Print the kitchen slip here when I send an order (only if the kitchen has no printer)
            </span>
          </label>
        </>
      )}
      <Button
        variant="outline"
        className="h-11 w-full"
        disabled={busy || !connected}
        onClick={() =>
          run(() =>
            print([
              { text: "KaHapsay test print", center: true, bold: true },
              "rule",
              { left: "2 x Sample dish", right: "300.00" },
              { text: "The printer works.", center: true },
            ]),
          )
        }
      >
        Test print
      </Button>
    </div>
  );
}

import { useState } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { manilaToday, startOfMonth } from "@/lib/dates";
import { downloadCsv } from "./csv";
import { readSales } from "./pos-service";
import { exportFile, exportKinds, type ExportKind } from "./sales-export";

/** The owner's own copy of sales, to keep on a computer or a drive. */
export function SalesDownload({ branchId }: { branchId: string }) {
  const [from, setFrom] = useState(() => startOfMonth(manilaToday()));
  const [to, setTo] = useState(() => manilaToday());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function get(kind: ExportKind) {
    setProblem(null);
    setBusy(true);
    try {
      const data = await readSales({ branchId, from, to });
      downloadCsv(`rrms-${kind}-${from}-to-${to}.csv`, exportFile(data, kind));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Download my sales data"
      description="Keep your own copy. These files open in Excel."
    >
      <div className="flex flex-wrap gap-3">
        <FormField
          label="From"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <FormField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {exportKinds.map(([kind, label]) => (
          <Button
            key={kind}
            variant="outline"
            className="h-11 bg-card"
            disabled={busy || !from || !to}
            onClick={() => void get(kind)}
          >
            {label}
          </Button>
        ))}
      </div>
      <FormError message={problem} />
    </Panel>
  );
}

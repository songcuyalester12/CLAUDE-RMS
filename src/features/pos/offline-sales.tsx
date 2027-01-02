/** Uploads sales taken without internet, and shows the ones still waiting. */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { pesoExact } from "@/lib/format";
import { useOnline } from "@/lib/online";
import { toOrder } from "./offline-sale";
import { removeSale, uploadOutbox, useOutbox } from "./outbox";
import { uploadSale } from "./pos-service";
import { PrintButtons } from "./print-buttons";

export function OfflineSales() {
  const { can } = useAccess();
  const online = useOnline();
  const { sales } = useOutbox();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const allowed = can("pos.pay");
  const waiting = sales.length;

  const upload = useCallback(async () => {
    setBusy(true);
    const sent = await uploadOutbox(uploadSale);
    setBusy(false);
    if (sent === 0) return;
    toast.success(sent === 1 ? "1 offline sale uploaded." : `${sent} offline sales uploaded.`);
    await queryClient.invalidateQueries({ queryKey: ["pos"] });
  }, [queryClient]);

  useEffect(() => {
    if (!online || !allowed || waiting === 0) return;
    void upload();
    const timer = setInterval(() => void upload(), 30_000);
    return () => clearInterval(timer);
  }, [online, allowed, waiting, upload]);

  if (waiting === 0) return null;
  return (
    <div className="mb-4 rounded-lg border border-pos-action bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto font-semibold">
          {waiting === 1 ? "1 sale is" : `${waiting} sales are`} waiting to upload
        </p>
        <Button variant="outline" className="h-11 bg-card" onClick={() => setShown(!shown)}>
          {shown ? "Hide" : "Show"}
        </Button>
        {allowed && (
          <Button className="h-11" disabled={!online || busy} onClick={() => void upload()}>
            Upload now
          </Button>
        )}
      </div>
      {sales.some((sale) => sale.problem) && (
        <p className="mt-2 text-sm font-medium text-destructive">
          Some could not be uploaded. Tap Show to see why.
        </p>
      )}
      {shown && (
        <ul className="mt-2 divide-y">
          {sales.map((sale) => (
            <li key={sale.id} className="space-y-2 py-2">
              <p className="font-medium">
                {sale.ref}, {pesoExact(sale.total)}
              </p>
              {sale.problem && <p className="text-sm text-destructive">{sale.problem}</p>}
              <PrintButtons
                order={toOrder(sale)}
                unsaved={false}
                save={() => Promise.resolve()}
                note={sale.note}
                canPrice
              />
              {sale.problem && can("pos.manage") && (
                <Button
                  variant="ghost"
                  className="h-11 text-destructive"
                  onClick={() => {
                    const question = `Delete ${sale.ref}, ${pesoExact(sale.total)}? It will not appear in any report. Print or write it down first.`;
                    if (window.confirm(question)) removeSale(sale.id);
                  }}
                >
                  Delete this sale
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

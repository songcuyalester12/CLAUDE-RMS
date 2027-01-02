import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { formatDateTime } from "@/lib/dates";
import { acceptRequest, rejectRequest, setQr, setupQuery } from "./pos-service";
import { tableLabel } from "./table-label";
import { TableSettings } from "./table-settings";

/** What customers sent from their own phones. Nothing reaches the kitchen until staff accept it. */
export function RequestList({
  requests,
  onAccepted,
}: {
  requests: readonly { id: string; tableNo: string; at: string; items: string[] }[];
  onAccepted: (orderId: string) => void;
}) {
  const accept = useRecordAction(acceptRequest);
  const reject = useRecordAction(rejectRequest);
  const failed = (error: Error) => toast.error(error.message);
  if (requests.length === 0) return <p className="text-muted-foreground">Nothing is waiting.</p>;
  return (
    <ul className="space-y-3">
      {requests.map((request) => (
        <li key={request.id} className="rounded-lg border bg-card p-4">
          <h2 className="text-lg font-semibold">{tableLabel(request.tableNo)}</h2>
          <p className="text-sm text-muted-foreground">{formatDateTime(request.at)}</p>
          <ul className="my-2">
            {request.items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
          <p className="mb-2 text-sm">
            Check the table before accepting. Then press Send to kitchen.
          </p>
          <div className="flex gap-2">
            <Button
              className="h-11 flex-1"
              disabled={accept.isPending || reject.isPending}
              onClick={() => void accept.mutateAsync(request.id).then(onAccepted).catch(failed)}
            >
              Accept
            </Button>
            <Button
              variant="outline"
              className="h-11"
              disabled={accept.isPending || reject.isPending}
              onClick={() => void reject.mutateAsync(request.id).catch(failed)}
            >
              Reject
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Manager settings for the table map and customer ordering. */
export function FloorSettings({ branchId }: { branchId: string }) {
  const setup = useQuery(setupQuery(branchId));
  const qr = useRecordAction(setQr);
  const failed = (error: Error) => toast.error(error.message);
  if (!setup.data) return null;
  const link = setup.data.qrToken ? `${window.location.origin}/order/${setup.data.qrToken}` : null;
  return (
    <>
      <TableSettings branchId={branchId} />
      <Panel
        title="Customer ordering by QR"
        description="Customers order from their phones. Staff must accept each order."
      >
        {link && (
          <div className="mb-3 space-y-2">
            <p className="break-all rounded-md border p-2 text-sm">{link}?table=1</p>
            <p className="text-sm text-muted-foreground">
              Make one QR code per table, changing the number at the end. This works for customers
              only after KaHapsay POS is online.
            </p>
          </div>
        )}
        <Button
          variant={link ? "outline" : "default"}
          className="h-11"
          disabled={qr.isPending}
          onClick={() => void qr.mutateAsync({ branchId, on: !link }).catch(failed)}
        >
          {link ? "Turn off customer ordering" : "Turn on customer ordering"}
        </Button>
      </Panel>
    </>
  );
}

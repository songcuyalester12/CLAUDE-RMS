import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { EmptyNote, PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { SearchBox } from "@/components/shared/search-box";
import { SelectField } from "@/components/shared/select-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAccess } from "@/features/access/access-context";
import { useRecordAction } from "@/lib/database";
import {
  loyaltyAdminQuery,
  reissueCard,
  removeMember,
  saveProgram,
  type Admin,
} from "./loyalty-service";
import { FacebookSetting } from "./facebook";
import { Promos } from "./promos-panel";
import { QrCode } from "./qr-code";

export function LoyaltyPage() {
  const { access, can } = useAccess();
  const branches = access.branches.filter((branch) => branch.isActive);
  const [branch, setBranch] = useState("");
  const branchId = branch || branches[0]?.id || "";
  const allowed = can("pos.manage");
  const admin = useQuery({
    ...loyaltyAdminQuery(branchId),
    enabled: allowed && branchId !== "",
  });

  if (!allowed) return <EmptyNote>Only the owner or a manager can open this page.</EmptyNote>;
  return (
    <div className="max-w-3xl space-y-5">
      <PageIntro
        title="Loyalty Card"
        description="Stamps and free items for returning customers."
      />
      {branches.length > 1 && (
        <SelectField
          label="Branch"
          value={branchId}
          onChange={setBranch}
          options={branches.map((entry) => ({
            value: entry.id,
            label: `${entry.restaurantName}, ${entry.name}`,
          }))}
        />
      )}
      {!admin.data ? (
        <EmptyNote>{admin.error?.message ?? "Loading…"}</EmptyNote>
      ) : (
        <>
          <Settings key={branchId} branchId={branchId} data={admin.data} />
          {admin.data.joinToken && <StoreCode token={admin.data.joinToken} />}
          <FacebookSetting branchId={branchId} />
          <Promos branchId={branchId} />
          <Members branchId={branchId} data={admin.data} />
        </>
      )}
    </div>
  );
}

function Settings({ branchId, data }: { branchId: string; data: Admin }) {
  const save = useRecordAction(saveProgram);
  const [minimum, setMinimum] = useState(String(data.minimum));
  const [needed, setNeeded] = useState(String(data.needed));
  // Only items still on the menu, so a removed one can be saved without.
  const [chosen, setChosen] = useState(() =>
    data.rewardSizeIds.filter((id) => data.rewards.some((item) => item.sizeId === id)),
  );
  const [search, setSearch] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const on = data.joinToken !== null;

  function submit(turnOn: boolean) {
    setProblem(null);
    save
      .mutateAsync({
        branchId,
        on: turnOn,
        minimum: Number(minimum),
        needed: Number(needed),
        rewardSizeIds: chosen,
      })
      .then(() => toast.success("Saved."))
      .catch((error: Error) => setProblem(error.message));
  }

  return (
    <Panel
      title="Settings"
      description={on ? "The loyalty card is on." : "The loyalty card is off."}
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit(true);
        }}
      >
        <FormField
          label="Smallest order that earns a stamp (₱)"
          type="number"
          inputMode="decimal"
          min={0}
          step={0.01}
          required
          value={minimum}
          onChange={(event) => setMinimum(event.target.value)}
        />
        <FormField
          label="Stamps to fill the card"
          type="number"
          inputMode="numeric"
          min={1}
          max={30}
          step={1}
          required
          value={needed}
          onChange={(event) => setNeeded(event.target.value)}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            Free item choices ({chosen.length} ticked)
          </legend>
          <p className="text-sm text-muted-foreground">The customer picks one of these.</p>
          <SearchBox value={search} onChange={setSearch} placeholder="Item name" />
          <div className="max-h-64 overflow-y-auto rounded-md border px-3">
            {data.rewards
              .filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()))
              .map((item) => (
                <label key={item.sizeId} className="flex min-h-11 items-center gap-3">
                  <Checkbox
                    checked={chosen.includes(item.sizeId)}
                    onCheckedChange={(value) =>
                      setChosen((current) =>
                        value === true
                          ? [...current, item.sizeId]
                          : current.filter((id) => id !== item.sizeId),
                      )
                    }
                  />
                  <span>{item.name}</span>
                </label>
              ))}
          </div>
        </fieldset>
        <FormError message={problem} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="h-11" disabled={save.isPending}>
            {on ? "Save" : "Turn on loyalty card"}
          </Button>
          {on && (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={save.isPending}
              onClick={() => submit(false)}
            >
              Turn off
            </Button>
          )}
        </div>
      </form>
    </Panel>
  );
}

function StoreCode({ token }: { token: string }) {
  const link = `${window.location.origin}/join/${token}`;
  return (
    <Panel
      title="Store sign-up QR"
      description="Print this and put it at the counter. Customers scan it to get their card."
    >
      <div className="space-y-3 text-center">
        <QrCode value={link} label="Sign-up QR code" saveAs="loyalty-sign-up-qr.png" />
        <p className="break-all text-sm">{link}</p>
      </div>
    </Panel>
  );
}

function Members({ branchId, data }: { branchId: string; data: Admin }) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = data.members.filter(
    (member) => member.name.toLowerCase().includes(wanted) || member.mobile.includes(wanted),
  );
  return (
    <Panel title={`Members (${data.members.length})`}>
      {data.members.length === 0 ? (
        <p className="text-muted-foreground">No members yet.</p>
      ) : (
        <>
          <SearchBox value={search} onChange={setSearch} placeholder="Name or mobile number" />
          <ul className="divide-y">
            {shown.slice(0, 100).map((member) => (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div className="min-w-0">
                  <p className="break-words font-medium">{member.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {member.mobile}, {member.stamps} of {data.needed} stamps
                    {member.promoOk && ", wants promos"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <FormDialog
                    title={`New phone: ${member.name}`}
                    trigger={
                      <Button variant="outline" className="h-11 bg-card">
                        New phone
                      </Button>
                    }
                  >
                    {() => <Reissue branchId={branchId} memberId={member.id} />}
                  </FormDialog>
                  <FormDialog
                    title={`Delete ${member.name}?`}
                    trigger={
                      <Button variant="ghost" className="h-11 text-destructive">
                        Delete
                      </Button>
                    }
                  >
                    {(close) => <Remove branchId={branchId} memberId={member.id} close={close} />}
                  </FormDialog>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

function Reissue({ branchId, memberId }: { branchId: string; memberId: string }) {
  const reissue = useRecordAction(reissueCard);
  const [card, setCard] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  if (card) {
    const link = `${window.location.origin}/card/${card}`;
    return (
      <div className="space-y-3 text-center">
        <p>Let the customer scan this with the new phone.</p>
        <QrCode value={link} label="New card QR code" />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p>First check that this is their mobile number. The card on the old phone stops working.</p>
      <FormError message={problem} />
      <Button
        className="h-11 w-full"
        disabled={reissue.isPending}
        onClick={() =>
          void reissue
            .mutateAsync({ branchId, memberId })
            .then(setCard)
            .catch((error: Error) => setProblem(error.message))
        }
      >
        Show new card QR
      </Button>
    </div>
  );
}

function Remove({
  branchId,
  memberId,
  close,
}: {
  branchId: string;
  memberId: string;
  close: () => void;
}) {
  const remove = useRecordAction(removeMember);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <p>Their name, number and stamps are removed. This cannot be undone.</p>
      <FormError message={problem} />
      <Button
        variant="destructive"
        className="h-11 w-full"
        disabled={remove.isPending}
        onClick={() =>
          void remove
            .mutateAsync({ branchId, memberId })
            .then(close)
            .catch((error: Error) => setProblem(error.message))
        }
      >
        Delete member
      </Button>
    </div>
  );
}

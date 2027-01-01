import { useSuspenseQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormDialog } from "@/components/shared/form-dialog";
import { FormError, FormField } from "@/components/shared/form-field";
import { PageIntro } from "@/components/shared/page-intro";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/features/access/access-context";
import { locationsQuery, useInventoryAction, type StorageLocation } from "./inventory-service";
import { useBranches } from "./use-branches";

export function LocationsPage() {
  const { can } = useAccess();
  const { options: branches } = useBranches();
  const { data: locations } = useSuspenseQuery(locationsQuery);
  const canManage = can("inventory.manage");

  return (
    <div className="max-w-4xl space-y-5">
      <PageIntro
        title="Storage locations"
        description="Where stock is kept. Each location has its own balance."
      />
      {branches.map((branch) => (
        <Panel key={branch.value} title={branch.label}>
          <ul className="divide-y border-y">
            {locations
              .filter((location) => location.branch_id === branch.value)
              .map((location) => (
                <li
                  key={location.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    {location.name} <StatusBadge active={location.is_active} />
                  </div>
                  {canManage && <LocationActions location={location} />}
                </li>
              ))}
          </ul>
          {canManage && (
            <div className="mt-4">
              <FormDialog
                title={`Add a location to ${branch.label}`}
                trigger={
                  <Button variant="outline" className="h-10 bg-card">
                    <Plus aria-hidden="true" /> Add location
                  </Button>
                }
              >
                {(close) => <LocationForm branchId={branch.value} close={close} />}
              </FormDialog>
            </div>
          )}
        </Panel>
      ))}
    </div>
  );
}

function LocationActions({ location }: { location: StorageLocation }) {
  const setActive = useInventoryAction("setLocationActive");
  const change = (isActive: boolean) =>
    setActive.mutate(
      { id: location.id, isActive },
      {
        onSuccess: () =>
          toast.success(`${location.name} was ${isActive ? "reactivated" : "deactivated"}.`),
        onError: (error) => toast.error(error.message),
      },
    );
  return (
    <div className="flex shrink-0 gap-2">
      <FormDialog
        title={`Rename ${location.name}`}
        trigger={
          <Button variant="outline" className="h-10 bg-card" aria-label={`Rename ${location.name}`}>
            <Pencil aria-hidden="true" /> Rename
          </Button>
        }
      >
        {(close) => (
          <LocationForm branchId={location.branch_id} location={location} close={close} />
        )}
      </FormDialog>
      {location.is_active ? (
        <ConfirmDialog
          trigger={
            <Button
              variant="ghost"
              className="h-10 text-destructive hover:text-destructive"
              disabled={setActive.isPending}
            >
              Deactivate
            </Button>
          }
          title={`Deactivate ${location.name}?`}
          description="It can no longer be used. This works only when it holds no stock."
          confirmLabel="Deactivate"
          onConfirm={() => change(false)}
        />
      ) : (
        <Button
          variant="outline"
          className="h-10 bg-card"
          disabled={setActive.isPending}
          onClick={() => change(true)}
        >
          Reactivate
        </Button>
      )}
    </div>
  );
}

function LocationForm({
  branchId,
  location,
  close,
}: {
  branchId: string;
  location?: StorageLocation;
  close: () => void;
}) {
  const save = useInventoryAction("saveLocation");
  const [id] = useState(() => location?.id ?? crypto.randomUUID());
  const [name, setName] = useState(location?.name ?? "");
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(
          { id, branchId, name },
          {
            onSuccess: () => {
              toast.success("Storage location saved.");
              close();
            },
          },
        );
      }}
    >
      <FormField
        label="Name"
        required
        maxLength={60}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <FormError
        message={
          save.error?.message.startsWith("This name")
            ? "This branch already has a location with this name."
            : (save.error?.message ?? null)
        }
      />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

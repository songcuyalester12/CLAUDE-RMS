import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { useRecordAction } from "@/lib/database";
import { addTable, floorQuery, removeTable, renameTable } from "./pos-service";

const failed = (error: Error) => toast.error(error.message);

/** The manager's list of tables and what each is called. */
export function TableSettings({ branchId }: { branchId: string }) {
  const floor = useQuery(floorQuery(branchId));
  const add = useRecordAction(addTable);
  const [name, setName] = useState("");
  if (!floor.data) return null;
  return (
    <Panel title="Tables" description="Name each table, such as 1, Window or VIP Room.">
      <ul className="mb-3 space-y-2">
        {floor.data.tables.map((table) => (
          <TableRow key={table.id} id={table.id!} name={table.name} />
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add
            .mutateAsync({ branchId, id: crypto.randomUUID(), name })
            .then(() => setName(""))
            .catch(failed);
        }}
      >
        <FormField
          label="New table name"
          required
          maxLength={20}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" className="h-11" disabled={add.isPending}>
          Add table
        </Button>
      </form>
    </Panel>
  );
}

function TableRow({ id, name }: { id: string; name: string }) {
  const rename = useRecordAction(renameTable);
  const remove = useRecordAction(removeTable);
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <li>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void rename
            .mutateAsync({ id, name: typed ?? name })
            .then(() => {
              setTyped(null);
              toast.success("Table renamed.");
            })
            .catch(failed);
        }}
      >
        <FormField
          label="Table name"
          required
          maxLength={20}
          value={typed ?? name}
          onChange={(event) => setTyped(event.target.value)}
        />
        <Button type="submit" className="h-11" disabled={rename.isPending || typed === null}>
          Save
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11 bg-card"
          disabled={remove.isPending}
          onClick={() => void remove.mutateAsync(id).catch(failed)}
        >
          Remove
        </Button>
      </form>
    </li>
  );
}

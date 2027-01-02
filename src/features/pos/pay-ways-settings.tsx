import { ArrowDown, ArrowUp } from "lucide-react";
import { useState, type FormEvent } from "react";

import { FormDialog } from "@/components/shared/form-dialog";
import { FormError } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useRecordAction } from "@/lib/database";
import { savePayWays, usePayWays } from "./pay-ways";
import { nextOwnWay, type PayWay } from "./payments";

/** Where the owner switches, renames, arranges and adds ways of paying. */
export function PayWaysSettings({ branchId }: { branchId: string }) {
  const ways = usePayWays(branchId);
  return (
    <FormDialog
      title="Ways of paying"
      description="Switch off what you do not use. Arrange them with the arrows."
      trigger={
        <Button variant="outline" className="h-11">
          Ways of paying
        </Button>
      }
    >
      {(close) => <PayWaysForm branchId={branchId} ways={ways} close={close} />}
    </FormDialog>
  );
}

export function PayWaysForm({
  branchId,
  ways,
  close,
}: {
  branchId: string;
  ways: readonly PayWay[];
  close: () => void;
}) {
  const save = useRecordAction(savePayWays);
  const [list, setList] = useState<PayWay[]>(() => [...ways]);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (method: PayWay["method"], part: Partial<PayWay>) =>
    setList((all) => all.map((way) => (way.method === method ? { ...way, ...part } : way)));
  const move = (index: number, by: number) =>
    setList((all) => {
      const next = [...all];
      const [way] = next.splice(index, 1);
      next.splice(index + by, 0, way!);
      return next;
    });
  const free = nextOwnWay(list);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (list.some((way) => !way.label.trim())) return setProblem("Give every way a name.");
    setProblem(null);
    try {
      await save.mutateAsync({
        branchId,
        ways: list.map((way) => ({ ...way, label: way.label.trim() })),
      });
      close();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <ul className="space-y-2">
        {list.map((way, index) => (
          <li key={way.method} className="flex items-center gap-2">
            <Checkbox
              aria-label={`Use ${way.label || "this way"}`}
              checked={way.enabled}
              disabled={way.method === "cash"}
              onCheckedChange={(checked) => change(way.method, { enabled: checked === true })}
            />
            <Input
              aria-label="Name"
              className="h-11 flex-1"
              value={way.label}
              maxLength={20}
              disabled={way.method === "cash"}
              onChange={(event) => change(way.method, { label: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              className="h-11 w-9 px-0"
              aria-label={`Move ${way.label} up`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-11 w-9 px-0"
              aria-label={`Move ${way.label} down`}
              disabled={index === list.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      {free && (
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full"
          onClick={() => setList((all) => [...all, { method: free, label: "", enabled: true }])}
        >
          Add way of paying
        </Button>
      )}
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

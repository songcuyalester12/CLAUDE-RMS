import { ArrowDown, ArrowUp, ArrowUpToLine } from "lucide-react";
import { useState } from "react";

import { FormError } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useRecordAction } from "@/lib/database";
import { arrange, move, type CategorySetting } from "./category-layout";
import { setCategoryLayout } from "./pos-service";

/** For managers: tick what shows, and put the buttons in order. */
export function CategoryDialog({
  branchId,
  names,
  layout,
}: {
  branchId: string;
  names: readonly string[];
  layout: readonly CategorySetting[];
}) {
  const save = useRecordAction(setCategoryLayout);
  // Null while closed, so a refresh does not undo what is being arranged.
  const [draft, setDraft] = useState<CategorySetting[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function store(next: CategorySetting[]) {
    setProblem(null);
    try {
      await save.mutateAsync({ branchId, layout: next });
      setDraft(null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }

  return (
    <Dialog
      open={draft !== null}
      onOpenChange={(open) => {
        setProblem(null);
        setDraft(open ? arrange(names, layout) : null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11">
          Choose categories
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90vh] flex-col">
        <DialogHeader>
          <DialogTitle>Choose categories</DialogTitle>
          <DialogDescription>
            Tick to show. The top one appears first. Hidden categories stay in All items and search.
          </DialogDescription>
        </DialogHeader>
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {draft?.map((entry, index) => (
            <li key={entry.name} className="flex items-center gap-1 rounded-lg border p-2">
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
                <Checkbox
                  checked={!entry.hidden}
                  onCheckedChange={(checked) =>
                    setDraft(
                      draft.map((other) =>
                        other.name === entry.name ? { ...other, hidden: checked !== true } : other,
                      ),
                    )
                  }
                />
                <span className="min-w-0 break-words">{entry.name}</span>
              </label>
              {(
                [
                  ["Put first", ArrowUpToLine, 0],
                  ["Move up", ArrowUp, index - 1],
                  ["Move down", ArrowDown, index + 1],
                ] as const
              ).map(([label, Icon, to]) => (
                <Button
                  key={label}
                  variant="outline"
                  className="size-11 shrink-0 p-0"
                  aria-label={`${label}: ${entry.name}`}
                  disabled={to < 0 || to >= draft.length || to === index}
                  onClick={() => setDraft(move(draft, index, to))}
                >
                  <Icon aria-hidden="true" />
                </Button>
              ))}
            </li>
          ))}
        </ul>
        <FormError message={problem} />
        <div className="flex flex-wrap gap-2">
          <Button
            className="h-11 bg-pos-action text-white hover:bg-pos-action/90"
            disabled={save.isPending}
            onClick={() => void store(draft ?? [])}
          >
            Save
          </Button>
          <Button
            variant="outline"
            className="h-11"
            disabled={save.isPending}
            onClick={() => void store([])}
          >
            Reset to A to Z
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

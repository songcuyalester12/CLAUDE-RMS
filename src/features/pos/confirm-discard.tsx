import { useBlocker } from "@tanstack/react-router";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Asks before unsaved dishes are thrown away, by another order or by leaving the page. */
export function ConfirmDiscard({
  unsaved,
  waiting,
  onStay,
  onDiscard,
}: {
  unsaved: boolean;
  waiting: boolean;
  onStay: () => void;
  onDiscard: () => void;
}) {
  const blocker = useBlocker({
    shouldBlockFn: () => unsaved,
    enableBeforeUnload: () => unsaved,
    withResolver: true,
  });
  const blocked = blocker.status === "blocked";
  return (
    <AlertDialog open={waiting || blocked}>
      <AlertDialogContent className="bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle>Discard the dishes not yet saved?</AlertDialogTitle>
          <AlertDialogDescription>
            They have not been sent to the kitchen. Keep them, then use Send or Save for later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="h-11"
            onClick={() => (blocked ? blocker.reset() : onStay())}
          >
            Keep them
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-11"
            onClick={() => (blocked ? blocker.proceed() : onDiscard())}
          >
            Discard
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

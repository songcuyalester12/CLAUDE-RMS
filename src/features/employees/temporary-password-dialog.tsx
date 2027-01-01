import { Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface NewLogin {
  fullName: string;
  username: string;
  password: string;
}

/** The only time a temporary password is visible. */
export function TemporaryPasswordDialog({
  login,
  onClose,
}: {
  login: NewLogin | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={login !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="bg-card sm:max-w-md"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Login for {login?.fullName}</DialogTitle>
          <DialogDescription>
            Give these to {login?.fullName}. The password is shown only once, and they must choose
            their own at first login.
          </DialogDescription>
        </DialogHeader>
        {login && (
          <dl className="space-y-3 rounded-md bg-muted p-4">
            <div>
              <dt className="text-sm text-muted-foreground">Username</dt>
              <dd className="text-lg font-semibold">{login.username}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Temporary password</dt>
              <dd className="font-mono text-lg font-semibold">{login.password}</dd>
            </div>
          </dl>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            variant="outline"
            className="h-11 bg-card"
            onClick={() => {
              if (!login) return;
              navigator.clipboard
                .writeText(`Username: ${login.username}\nPassword: ${login.password}`)
                .then(() => toast.success("Copied."))
                .catch(() => toast.error("Could not copy. Please write it down."));
            }}
          >
            <Copy aria-hidden="true" /> Copy
          </Button>
          <Button className="h-11" onClick={onClose}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

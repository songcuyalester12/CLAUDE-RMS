import { CircleUserRound, KeyRound, LogOut } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { roleName } from "@/config/roles";
import { useAccess } from "@/features/access/access-context";
import { ChangePasswordForm } from "@/features/auth/change-password-form";
import { useSignOut } from "@/features/auth/use-sign-out";

export function UserMenu() {
  const { access } = useAccess();
  const signOut = useSignOut();
  const [changing, setChanging] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-10" aria-label="Your account">
            <CircleUserRound className="!size-6" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel>
            <span className="block">{access.fullName}</span>
            <span className="block font-normal text-muted-foreground">{roleName(access.role)}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="py-2.5" onSelect={() => setChanging(true)}>
            <KeyRound aria-hidden="true" /> Change password
          </DropdownMenuItem>
          <DropdownMenuItem className="py-2.5" onSelect={() => void signOut()}>
            <LogOut aria-hidden="true" /> Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={changing} onOpenChange={setChanging}>
        <DialogContent className="max-w-sm bg-card" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
          </DialogHeader>
          <ChangePasswordForm
            role={access.role}
            onDone={() => {
              setChanging(false);
              toast.success("Your password was changed.");
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

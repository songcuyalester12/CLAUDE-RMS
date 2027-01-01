import { Button } from "@/components/ui/button";
import type { Access } from "@/features/access/access";
import { AuthCard } from "./auth-card";
import { ChangePasswordForm } from "./change-password-form";
import { useSignOut } from "./use-sign-out";

/** Shown until someone replaces the temporary password they were given. */
export function TemporaryPasswordPage({ access }: { access: Access }) {
  const signOut = useSignOut();
  return (
    <AuthCard title={`Welcome, ${access.fullName}`}>
      <p className="text-sm">
        Choose your own password before you start. Do not share it with anyone, not even your
        manager.
      </p>
      <ChangePasswordForm role={access.role} currentLabel="Temporary password" />
      <Button variant="ghost" className="h-11 w-full" onClick={() => void signOut()}>
        Log out
      </Button>
    </AuthCard>
  );
}

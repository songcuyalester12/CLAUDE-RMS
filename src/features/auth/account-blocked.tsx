import { Button } from "@/components/ui/button";
import { AuthCard } from "./auth-card";
import { useSignOut } from "./use-sign-out";

const messages = {
  inactive: "This account is not active. Ask your manager or the owner for help.",
  "no-branch":
    "Your account has no open branch right now. Ask your manager or the owner to assign you to one.",
};

export function AccountBlocked({ reason }: { reason: keyof typeof messages }) {
  const signOut = useSignOut();
  return (
    <AuthCard title="You cannot open this yet">
      <p>{messages[reason]}</p>
      <Button className="h-11 w-full" onClick={() => void signOut()}>
        Log out
      </Button>
    </AuthCard>
  );
}

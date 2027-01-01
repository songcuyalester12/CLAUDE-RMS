import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { business } from "@/config/business";
import { AuthCard } from "@/features/auth/auth-card";
import { supabase } from "@/integrations/supabase/client";
import { minPasswordLength } from "@/lib/login";

const title = `Choose a password | ${business.shortName}`;
const description = "Choose a new password from the link in your email.";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPasswordPage,
});

// Only accounts with a real email get a reset link, and that is the owner.
const minimum = minPasswordLength("owner");

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [link, setLink] = useState<"checking" | "valid" | "expired">("checking");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setLink("valid");
    });
    // The link's session may already be stored by the time this page listens.
    void supabase.auth.getSession().then(({ data: { session } }) => {
      setLink((current) => (current === "valid" || session ? "valid" : "expired"));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const save = useMutation({
    mutationFn: async () => {
      if (password.length < minimum) throw new Error(`Use at least ${minimum} characters.`);
      if (password !== repeat) throw new Error("The two passwords are not the same.");
      const { error } = await supabase.auth.updateUser({ password });
      if (error?.code === "weak_password") {
        throw new Error("That password is too easy to guess or has been leaked. Choose another.");
      }
      if (error?.code === "same_password") {
        throw new Error("Choose a password different from the old one.");
      }
      if (error) throw new Error("The password could not be saved. Ask for a new link.");
    },
    onSuccess: () => navigate({ to: "/", replace: true }),
  });

  if (link === "checking") {
    return (
      <AuthCard title="Choose your password">
        <p className="text-muted-foreground">Checking your link…</p>
      </AuthCard>
    );
  }
  if (link === "expired") {
    return (
      <AuthCard title="This link no longer works">
        <p>Links work once and expire after a short time. Ask for a new one.</p>
        <Button asChild className="h-11 w-full">
          <Link to="/auth">Back to login</Link>
        </Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose your password">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <FormField
          label="New password"
          hint={`At least ${minimum} characters`}
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FormField
          label="New password again"
          type="password"
          autoComplete="new-password"
          required
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
        />
        <FormError message={save.error?.message ?? null} />
        <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save password"}
        </Button>
      </form>
    </AuthCard>
  );
}

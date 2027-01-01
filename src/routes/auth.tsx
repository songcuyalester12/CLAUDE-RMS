import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { business } from "@/config/business";
import { AuthCard } from "@/features/auth/auth-card";
import { supabase } from "@/integrations/supabase/client";
import { toLoginEmail } from "@/lib/login";
import { prepareOwnerAccount } from "@/lib/password.functions";

const title = `Log in | ${business.shortName}`;
const description = "Employee login. Accounts are created by the restaurant's administrators.";

export const Route = createFileRoute("/auth")({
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
  component: AuthPage,
});

function AuthPage() {
  const [view, setView] = useState<"login" | "forgot">("login");
  return view === "login" ? (
    <LoginForm onForgot={() => setView("forgot")} />
  ) : (
    <ForgotForm onBack={() => setView("login")} />
  );
}

function LoginForm({ onForgot }: { onForgot: () => void }) {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) void navigate({ to: "/", replace: true });
    });
  }, [navigate]);

  const login = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.signInWithPassword({
        email: toLoginEmail(identifier),
        password,
      });
      if (!error) return;
      if (error.code === "invalid_credentials") {
        throw new Error("Wrong username or password. Please try again.");
      }
      if (error.status === 429) throw new Error("Too many tries. Wait a minute, then try again.");
      throw new Error("Could not log in. Check your internet connection and try again.");
    },
    onSuccess: () => navigate({ to: "/", replace: true }),
  });

  return (
    <AuthCard title="Log in">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          login.mutate();
        }}
      >
        <FormField
          label="Username or email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
        />
        <FormField
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FormError message={login.error?.message ?? null} />
        <Button type="submit" className="h-11 w-full" disabled={login.isPending}>
          {login.isPending ? "Logging in…" : "Log in"}
        </Button>
      </form>
      <Button variant="ghost" className="h-11 w-full" onClick={onForgot}>
        Forgot password or first time as owner
      </Button>
    </AuthCard>
  );
}

function ForgotForm({ onBack }: { onBack: () => void }) {
  const prepare = useServerFn(prepareOwnerAccount);
  const [email, setEmail] = useState("");

  const send = useMutation({
    mutationFn: async () => {
      await prepare({ data: { email } });
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error?.status === 429) {
        throw new Error("An email was sent recently. Wait a few minutes, then try again.");
      }
      if (error) throw new Error("The email could not be sent. Please try again.");
    },
  });

  return (
    <AuthCard title="Set or reset your password">
      <p className="text-sm">
        <strong className="font-semibold">Employees with a username:</strong> ask your administrator
        or the owner for a new password.
      </p>
      {send.isSuccess ? (
        <p role="status" className="rounded-md bg-accent px-4 py-3 text-sm">
          If this email has an account, a link is on its way. Open it to choose your password. Check
          your spam folder too.
        </p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            send.mutate();
          }}
        >
          <FormField
            label="Owner's email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <FormError message={send.error?.message ?? null} />
          <Button type="submit" className="h-11 w-full" disabled={send.isPending}>
            {send.isPending ? "Sending…" : "Email me a link"}
          </Button>
        </form>
      )}
      <Button variant="ghost" className="h-11 w-full" onClick={onBack}>
        Back to login
      </Button>
    </AuthCard>
  );
}

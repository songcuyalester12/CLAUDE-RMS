import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import type { RoleId } from "@/config/roles";
import { accessKey } from "@/features/access/access";
import { supabase } from "@/integrations/supabase/client";
import { minPasswordLength } from "@/lib/login";
import { changeOwnPassword } from "@/lib/password.functions";

interface ChangePasswordFormProps {
  role: RoleId;
  currentLabel?: string;
  onDone?: () => void;
}

export function ChangePasswordForm({
  role,
  currentLabel = "Current password",
  onDone,
}: ChangePasswordFormProps) {
  const change = useServerFn(changeOwnPassword);
  const queryClient = useQueryClient();
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const minimum = minPasswordLength(role);

  const save = useMutation({
    mutationFn: async () => {
      if (next.length < minimum) throw new Error(`Use at least ${minimum} characters.`);
      if (next !== repeat) throw new Error("The two new passwords are not the same.");
      const { data } = await supabase.auth.getSession();
      const email = data.session?.user.email;
      if (!email) throw new Error("Please log in again.");
      const result = await change({ data: { currentPassword: current, newPassword: next } });
      if (!result.ok) throw new Error(result.message);
      // Changing the password ends old sessions, so start a new one right away.
      const { error } = await supabase.auth.signInWithPassword({ email, password: next });
      if (error) throw new Error("Password saved. Please log in with it.");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: accessKey });
      await router.invalidate();
      onDone?.();
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <FormField
        label={currentLabel}
        type="password"
        autoComplete="current-password"
        required
        value={current}
        onChange={(event) => setCurrent(event.target.value)}
      />
      <FormField
        label="New password"
        hint={`At least ${minimum} characters`}
        type="password"
        autoComplete="new-password"
        required
        value={next}
        onChange={(event) => setNext(event.target.value)}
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
        {save.isPending ? "Saving…" : "Save new password"}
      </Button>
    </form>
  );
}

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { minPasswordLength } from "./login";

/**
 * Called before a password reset email is requested. When the address is the invited owner's
 * and has no account yet, it creates one without a password: only someone who can open that
 * inbox can set it. The answer is always the same, so it reveals nothing about any address.
 */
export const prepareOwnerAccount = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ email: z.string().max(200) }).parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = data.email.trim().toLowerCase();
    const invitation = await supabaseAdmin
      .from("owner_invitations")
      .select("email")
      .eq("email", email)
      .is("accepted_at", null)
      .maybeSingle();
    if (invitation.error) console.error("owner invitation lookup failed", invitation.error.code);
    if (invitation.data) {
      const { error } = await supabaseAdmin.auth.admin.createUser({ email, email_confirm: true });
      if (error) console.error("owner account creation failed", error.code);
    }
    return { ok: true };
  });

type ChangeResult = { ok: true } | { ok: false; message: string };

/** Lets someone replace their own password after proving they know the current one. */
export const changeOwnPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        currentPassword: z.string().min(1).max(200),
        newPassword: z.string().min(8).max(72),
      })
      .parse(data),
  )
  .handler(async ({ data, context }): Promise<ChangeResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [role, user] = await Promise.all([
      supabaseAdmin.from("user_roles").select("role").eq("user_id", context.userId).single(),
      supabaseAdmin.auth.admin.getUserById(context.userId),
    ]);
    const email = user.data.user?.email;
    if (role.error || !email) return { ok: false, message: "This account is not active." };

    const minimum = minPasswordLength(role.data.role);
    if (data.newPassword.length < minimum) {
      return { ok: false, message: `Use at least ${minimum} characters.` };
    }
    if (data.newPassword === data.currentPassword) {
      return { ok: false, message: "Choose a password different from the current one." };
    }

    const check = await fetch(`${process.env["SUPABASE_URL"]}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: process.env["SUPABASE_PUBLISHABLE_KEY"] ?? "",
        "content-type": "application/json",
      },
      body: JSON.stringify({ email, password: data.currentPassword }),
    });
    if (!check.ok) return { ok: false, message: "The current password is not correct." };

    const saved = await supabaseAdmin.auth.admin.updateUserById(context.userId, {
      password: data.newPassword,
    });
    if (saved.error) {
      if (saved.error.code === "weak_password") {
        return {
          ok: false,
          message: "That password is too easy to guess or has been leaked. Choose another.",
        };
      }
      console.error("password change failed", saved.error.code);
      return { ok: false, message: "The password could not be saved. Please try again." };
    }
    const finished = await supabaseAdmin.rpc("finish_password_change", {
      _user_id: context.userId,
    });
    if (finished.error) throw new Error("Could not finish the password change");
    return { ok: true };
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { roles } from "@/config/roles";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { usernameSchema, usernameToEmail } from "./login";
import { temporaryPassword } from "./passwords.server";

type AccountResult = { ok: true; password: string } | { ok: false; message: string };

const NOT_ALLOWED = "You are not allowed to do this.";

/** Creates a login and employee record. The database checks the caller's role and branches. */
export const createEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        fullName: z.string().trim().min(1).max(80),
        username: usernameSchema,
        role: z.enum(roles.map((role) => role.id)),
        branchIds: z.array(z.uuid()).min(1).max(200),
      })
      .parse(data),
  )
  .handler(async ({ data, context }): Promise<AccountResult> => {
    const allowed = await context.supabase.rpc("can_grant_access", {
      _role: data.role,
      _branch_ids: data.branchIds,
    });
    if (allowed.error) throw new Error("Could not check permissions");
    if (!allowed.data) return { ok: false, message: NOT_ALLOWED };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const password = temporaryPassword();
    const created = await supabaseAdmin.auth.admin.createUser({
      email: usernameToEmail(data.username),
      password,
      email_confirm: true,
    });
    if (created.error) {
      if (created.error.code === "email_exists") {
        return { ok: false, message: `The username "${data.username}" is already used.` };
      }
      console.error("createUser failed", created.error.code);
      return { ok: false, message: "The account could not be created. Please try again." };
    }

    // Runs as the caller, so the database checks permission again and logs who did it.
    const registered = await context.supabase.rpc("register_employee", {
      _user_id: created.data.user.id,
      _full_name: data.fullName,
      _username: data.username,
      _role: data.role,
      _branch_ids: data.branchIds,
    });
    if (registered.error) {
      await supabaseAdmin.auth.admin.deleteUser(created.data.user.id);
      console.error("register_employee failed", registered.error.code);
      return { ok: false, message: "The account could not be created. Please try again." };
    }
    return { ok: true, password };
  });

export const resetEmployeePassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ userId: z.uuid() }).parse(data))
  .handler(async ({ data, context }): Promise<AccountResult> => {
    const started = await context.supabase.rpc("begin_password_reset", { _user_id: data.userId });
    if (started.error) {
      if (started.error.code === "42501") return { ok: false, message: NOT_ALLOWED };
      throw new Error("Could not start the password reset");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const password = temporaryPassword();
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { password });
    if (error) {
      console.error("password reset failed", error.code);
      return { ok: false, message: "The password could not be reset. Please try again." };
    }
    return { ok: true, password };
  });

import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { readOutbox } from "@/features/pos/outbox";
import { supabase } from "@/integrations/supabase/client";
import { forgetSaved } from "@/lib/offline-cache";

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    const waiting = readOutbox().sales.length;
    if (
      waiting > 0 &&
      !window.confirm(
        `Offline sales not yet uploaded: ${waiting}. They stay on this tablet and upload after someone signs in with internet. Sign out?`,
      )
    ) {
      return;
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    forgetSaved();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  };
}

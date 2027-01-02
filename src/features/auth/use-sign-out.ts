import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { forgetSaved } from "@/lib/offline-cache";

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    forgetSaved();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  };
}

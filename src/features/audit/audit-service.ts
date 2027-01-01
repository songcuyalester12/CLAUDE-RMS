import { infiniteQueryOptions } from "@tanstack/react-query";

import { ALL_BRANCHES } from "@/config/business";
import { supabase } from "@/integrations/supabase/client";

const PAGE_SIZE = 25;

export interface AuditSearch {
  branch?: string;
  entity?: string;
}

async function fetchPage(branch: string, entity: string, before: number | null) {
  let query = supabase
    .from("audit_logs")
    .select(
      "id, occurred_at, actor_name, actor_role, location, action, entity, entity_label, old_values, new_values",
    )
    .order("id", { ascending: false })
    .limit(PAGE_SIZE);
  if (branch !== ALL_BRANCHES) query = query.contains("branch_ids", [branch]);
  if (entity !== "all") query = query.eq("entity", entity);
  if (before !== null) query = query.lt("id", before);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export type AuditEntry = Awaited<ReturnType<typeof fetchPage>>[number];

/** Newest first. The database returns only entries this person may read. */
export function auditQuery({ branch = ALL_BRANCHES, entity = "all" }: AuditSearch) {
  return infiniteQueryOptions({
    queryKey: ["audit-logs", branch, entity],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => fetchPage(branch, entity, pageParam),
    getNextPageParam: (page) => (page.length < PAGE_SIZE ? null : (page.at(-1)?.id ?? null)),
  });
}

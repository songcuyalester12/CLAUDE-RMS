/** The store's Facebook page: a follow button for customers, and the owner's setting for its link. */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { FormError, FormField } from "@/components/shared/form-field";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { call, useRecordAction } from "@/lib/database";

const linkQuery = (token: string) =>
  queryOptions({
    queryKey: ["loyalty-facebook", token],
    queryFn: async () =>
      z
        .string()
        .nullable()
        .parse(await call("loyalty_facebook", { _token: token })),
  });

/** Takes the sign-up code or a card code. Following is the customer's choice. */
export function FollowButton({ token }: { token: string }) {
  const link = useQuery(linkQuery(token));
  if (!link.data) return null;
  return (
    <Button asChild variant="outline" className="h-12 w-full bg-card">
      <a href={link.data} target="_blank" rel="noopener noreferrer">
        Follow us on Facebook
      </a>
    </Button>
  );
}

const settingsSchema = z.object({ canEdit: z.boolean(), url: z.string().nullable() });

export function FacebookSetting({ branchId }: { branchId: string }) {
  const settings = useQuery(
    queryOptions({
      queryKey: ["loyalty-facebook", "settings", branchId],
      queryFn: async () =>
        settingsSchema.parse(await call("loyalty_facebook_settings", { _branch_id: branchId })),
    }),
  );
  if (!settings.data?.canEdit) return null;
  return <LinkForm key={branchId} branchId={branchId} saved={settings.data.url ?? ""} />;
}

const saveLink = (input: { branchId: string; url: string }) =>
  call("loyalty_save_facebook", { _branch_id: input.branchId, _url: input.url });

function LinkForm({ branchId, saved }: { branchId: string; saved: string }) {
  const save = useRecordAction(saveLink);
  const [url, setUrl] = useState(saved);
  return (
    <Panel
      title="Facebook page"
      description="Adds a “Follow us on Facebook” button to the sign-up page and the cards. Only the owner can change it."
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save
            .mutateAsync({ branchId, url })
            .then(() => toast.success("Facebook link saved."))
            // Shown under the field.
            .catch(() => undefined);
        }}
      >
        <FormField
          label="Link to your Facebook page"
          type="text"
          inputMode="url"
          placeholder="facebook.com/yourstore"
          maxLength={300}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
        <p className="text-sm text-muted-foreground">Leave it empty to hide the button.</p>
        <FormError message={save.error?.message ?? null} />
        <Button type="submit" className="h-11" disabled={save.isPending}>
          Save link
        </Button>
      </form>
    </Panel>
  );
}

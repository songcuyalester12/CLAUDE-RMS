import { Check } from "lucide-react";

import { getModule, type ModuleId } from "@/config/modules";
import { roles } from "@/config/roles";
import { useAccess } from "@/features/access/access-context";
import { Panel } from "./panel";

/** Stands in for a module until it is built. Replace it in that module's route file. */
export function ModulePlaceholder({ moduleId }: { moduleId: ModuleId }) {
  const module = getModule(moduleId);
  const { access } = useAccess();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-panel text-primary">
          <module.icon className="size-6" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{module.title}</h1>
          <p className="mt-1 text-muted-foreground">{module.summary}</p>
        </div>
      </div>

      <p className="rounded-lg border border-dashed border-input bg-card px-4 py-3 text-sm">
        <strong className="font-semibold">This page is not ready yet.</strong> It will be added in a
        later version.
      </p>

      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <Panel title="What you will be able to do here">
          <ul className="space-y-3">
            {module.planned.map((item) => (
              <li key={item} className="flex gap-3">
                <Check className="mt-1 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Who will use it">
          <ul className="space-y-3">
            {roles
              .filter((role) => access.permissions[moduleId]?.includes(role.id))
              .map((role) => (
                <li key={role.id}>{role.name}</li>
              ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

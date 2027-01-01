import type { ReactNode } from "react";

import { BrandMark } from "@/components/layout/brand-mark";
import { business } from "@/config/business";

/** Charcoal page with one white box, for every screen outside the main layout. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-panel p-4">
      <div className="flex items-center gap-3 text-panel-foreground">
        <BrandMark className="size-10" />
        <div>
          <p className="text-lg leading-tight font-semibold">{business.shortName}</p>
          <p className="text-sm text-panel-muted">{business.systemName}</p>
        </div>
      </div>
      <div className="w-full max-w-sm space-y-5 rounded-lg bg-card p-6">
        <h1 className="text-xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

import type { ReactNode } from "react";

interface PageIntroProps {
  title: string;
  description?: string;
  children?: ReactNode;
}

/** The page heading, with its buttons beside it on wide screens. */
export function PageIntro({ title, description, children }: PageIntroProps) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1 text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-6 text-center text-muted-foreground">
      {children}
    </div>
  );
}

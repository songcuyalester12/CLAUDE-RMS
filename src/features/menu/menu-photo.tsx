import { UtensilsCrossed } from "lucide-react";

import { cn } from "@/lib/utils";

/** The square photo of a menu item. Without one, a plain tile keeps the rows aligned. */
export function MenuPhoto({
  url,
  name,
  className,
}: {
  url: string | undefined;
  name: string;
  className?: string;
}) {
  return url ? (
    <img
      src={url}
      alt={name}
      loading="lazy"
      className={cn("aspect-square shrink-0 rounded-md bg-muted object-cover", className)}
    />
  ) : (
    <span
      className={cn(
        "grid aspect-square shrink-0 place-items-center rounded-md bg-muted text-muted-foreground",
        className,
      )}
      aria-hidden="true"
    >
      <UtensilsCrossed className="size-1/3" />
    </span>
  );
}

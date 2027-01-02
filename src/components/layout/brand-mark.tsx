import { cn } from "@/lib/utils";

/** The KaHapsay logo. It sits on white so its colours read on the dark menu too. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src="/logo-mark.png"
      alt=""
      className={cn("rounded-md bg-white object-contain p-0.5", className)}
    />
  );
}

/** For the foot of the customers' pages. */
export function PoweredBy() {
  return (
    <p className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
      <img src="/logo-mark.png" alt="" className="size-6 object-contain" />
      Powered by KaHapsay POS
    </p>
  );
}

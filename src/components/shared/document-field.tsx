import { useQuery } from "@tanstack/react-query";
import { Camera, FileText } from "lucide-react";
import { useId } from "react";

import { Label } from "@/components/ui/label";
import { documentUrl } from "@/lib/documents";

interface DocumentFieldProps {
  label: string;
  hint?: string;
  file: File | null;
  onChange: (file: File | null) => void;
}

/** Picks a photo or PDF. On phones this offers the camera. It uploads when the form is sent. */
export function DocumentField({ label, hint, file, onChange }: DocumentFieldProps) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative flex min-h-11 items-center gap-3 rounded-md border border-dashed border-input bg-card px-3 py-2 focus-within:ring-2 focus-within:ring-ring">
        <Camera className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">
          {file ? file.name : <span className="text-muted-foreground">Take or choose a photo</span>}
        </span>
        <input
          id={id}
          type="file"
          accept="image/*,application/pdf"
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.files?.[0] ?? null)}
        />
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Opens a saved photo or PDF. Photos show a preview. */
export function DocumentPreview({ path, label }: { path: string; label: string }) {
  const url = useQuery({
    queryKey: ["document", path],
    queryFn: () => documentUrl(path),
    // The address expires after ten minutes.
    staleTime: 5 * 60_000,
    refetchInterval: 8 * 60_000,
  });
  if (url.isError) return <p className="text-muted-foreground">The photo did not load.</p>;
  if (!url.data) return <p className="text-muted-foreground">Loading…</p>;
  return (
    <a
      href={url.data}
      target="_blank"
      rel="noreferrer"
      className="block w-fit rounded-md font-medium underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
    >
      {path.endsWith(".pdf") ? (
        <span className="flex items-center gap-2">
          <FileText className="size-5" aria-hidden="true" /> Open {label}
        </span>
      ) : (
        <img
          src={url.data}
          alt={label}
          loading="lazy"
          className="max-h-80 min-h-24 max-w-full rounded-md border object-contain"
        />
      )}
    </a>
  );
}

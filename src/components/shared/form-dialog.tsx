import { useState, type ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface FormDialogProps {
  title: string;
  description?: string;
  trigger?: ReactNode;
  /** Only when the page decides when to open it, instead of a trigger. */
  open?: boolean;
  onClose?: () => void;
  /** The form is created on opening, so it always starts fresh. */
  children: (close: () => void) => ReactNode;
}

export function FormDialog({
  title,
  description,
  trigger,
  open,
  onClose,
  children,
}: FormDialogProps) {
  const [ownOpen, setOwnOpen] = useState(false);
  function change(next: boolean) {
    setOwnOpen(next);
    if (!next) onClose?.();
  }
  return (
    <Dialog open={open ?? ownOpen} onOpenChange={change}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent
        className="max-h-svh overflow-y-auto bg-card sm:max-w-md"
        {...(!description && { "aria-describedby": undefined })}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children(() => change(false))}
      </DialogContent>
    </Dialog>
  );
}

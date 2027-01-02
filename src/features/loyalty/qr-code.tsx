import QRCode from "qrcode";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

/** Drawn on the device itself: nothing is sent to another website. */
export function QrCode({
  value,
  label,
  saveAs,
}: {
  value: string;
  label: string;
  /** Adds a button that saves the picture, for printing on its own. */
  saveAs?: string;
}) {
  const [source, setSource] = useState("");
  useEffect(() => {
    let current = true;
    void QRCode.toDataURL(value, { width: 480, margin: 2 }).then((url) => {
      if (current) setSource(url);
    });
    return () => {
      current = false;
    };
  }, [value]);
  if (!source) return null;
  // Always black on white, or a scanner cannot read it.
  return (
    <div className="space-y-2">
      <img src={source} alt={label} className="mx-auto w-56 rounded-md bg-white" />
      {saveAs && (
        <Button asChild variant="outline" className="h-11">
          <a href={source} download={saveAs}>
            Download picture to print
          </a>
        </Button>
      )}
    </div>
  );
}

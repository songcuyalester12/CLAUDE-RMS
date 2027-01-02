import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetectorClass = new (options: { formats: string[] }) => Detector;

/** Android Chrome can read QR codes itself. Elsewhere there is no button, and staff type the number. */
export function ScanButton({ onScan }: { onScan: (text: string) => void }) {
  const Reader = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  const [scanning, setScanning] = useState(false);
  const [problem, setProblem] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const found = useRef(onScan);
  found.current = onScan;

  useEffect(() => {
    if (!scanning || !Reader) return;
    let stream: MediaStream | undefined;
    let timer = 0;
    let stopped = false;
    const reader = new Reader({ formats: ["qr_code"] });
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (stopped || !video.current) return stream.getTracks().forEach((track) => track.stop());
        video.current.srcObject = stream;
        await video.current.play();
        const look = async () => {
          const [code] = await reader.detect(video.current!).catch(() => []);
          if (stopped) return;
          if (code) {
            setScanning(false);
            found.current(code.rawValue);
          } else timer = window.setTimeout(() => void look(), 300);
        };
        void look();
      } catch {
        setProblem("The camera could not open. Type the mobile number instead.");
        setScanning(false);
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [scanning, Reader]);

  if (!Reader) return null;
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-card"
        onClick={() => {
          setProblem("");
          setScanning(!scanning);
        }}
      >
        {scanning ? "Stop camera" : "Scan the customer's QR"}
      </Button>
      {scanning && <video ref={video} muted playsInline className="w-full rounded-md" />}
      {problem && <p className="text-sm text-destructive">{problem}</p>}
    </div>
  );
}

import { useEffect, useRef, useState, type RefObject } from "react";

/** The front camera. The picture is taken by `takePhoto` when the person confirms. */
export function Camera({ video }: { video: RefObject<HTMLVideoElement | null> }) {
  const [problem, setProblem] = useState<string | null>(null);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    let closed = false;
    const failed = () =>
      setProblem("No camera. Allow the camera, or check that this device has one.");
    // Browsers only give the camera to a page that is online with https, or on localhost.
    if (!navigator.mediaDevices?.getUserMedia) {
      failed();
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user" }, audio: false })
      .then((opened) => {
        if (closed) return opened.getTracks().forEach((track) => track.stop());
        stream.current = opened;
        if (video.current) video.current.srcObject = opened;
      })
      .catch(failed);
    return () => {
      closed = true;
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, [video]);

  if (problem) return <p className="font-medium text-destructive">{problem}</p>;
  return (
    <video
      ref={video}
      autoPlay
      muted
      playsInline
      aria-label="Camera"
      className="aspect-[4/3] w-full -scale-x-100 rounded-lg bg-muted object-cover"
    />
  );
}

/** A small JPEG, about 15 KB, or null when the camera shows nothing yet. */
export function takePhoto(video: HTMLVideoElement | null): string | null {
  if (!video || !video.videoWidth) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = Math.round((320 * video.videoHeight) / video.videoWidth);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.6);
}

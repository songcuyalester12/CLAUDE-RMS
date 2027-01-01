import { supabase } from "@/integrations/supabase/client";

const MAX_BYTES = 10 * 1024 * 1024;

/** Phone photos are several MB. This keeps them readable at a fraction of that. */
async function shrink(file: File, maxSide: number): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    // Transparent pictures would otherwise turn black.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const smaller = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    return smaller && smaller.size < file.size ? smaller : file;
  } catch {
    // A format this browser cannot draw is sent as it is.
    return file;
  }
}

async function upload(
  bucket: string,
  folder: string,
  file: File,
  maxSide: number,
): Promise<string> {
  const body = await shrink(file, maxSide);
  if (body.size > MAX_BYTES) throw new Error("This file is larger than 10 MB.");
  const extension = body.type === "application/pdf" ? "pdf" : (body.type.split("/")[1] ?? "jpg");
  const path = `${folder}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from(bucket).upload(path, body, {
    contentType: body.type,
    upsert: false,
  });
  if (error) throw new Error("The file did not upload. Check the connection and try again.");
  return path;
}

/** Saves a photo or PDF under its branch and returns its path. It can never be replaced. */
export function uploadDocument(branchId: string, file: File): Promise<string> {
  // 2,000 pixels keeps the small print of an invoice readable.
  return upload("purchase-documents", branchId, file, 2000);
}

/** Saves a menu photo under its restaurant and returns its path. */
export function uploadMenuPhoto(restaurantId: string, file: File): Promise<string> {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error("Choose a photo."));
  return upload("menu-images", restaurantId, file, 1000);
}

/** Private addresses of menu photos, by path. They work for an hour. */
export async function menuPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from("menu-images").createSignedUrls(paths, 3600);
  if (error) throw error;
  return Object.fromEntries(
    data.flatMap((item) => (item.path && item.signedUrl ? [[item.path, item.signedUrl]] : [])),
  );
}

/** A private address that works for ten minutes. */
export async function documentUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from("purchase-documents")
    .createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

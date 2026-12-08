import { loadImageFile } from "./loadImage";

// Image compression helper used when a firefighter uploads a sick line
// photo (and anywhere else we accept user-supplied images). Resizes down
// to a max width, re-encodes as JPEG at ~82% quality, and returns a
// base64 data URL ready to stuff into a Postgres TEXT column.
//
// Keeps photos from iPhones (easily 5-10 MB raw) down to ~200-400 KB
// without visibly hurting quality. If we ever move to object storage
// (S3/R2) this function's output is still a valid data URL the
// uploader can send — just the storage backend would change.
export async function compressImage(file: File, maxWidth = 1200): Promise<string> {
  const { img } = await loadImageFile(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, maxWidth / img.naturalWidth);
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

// Opening a picture someone has chosen, pasted or dropped, so it can be shrunk
// on a canvas before it's sent.
//
// It's read as a data: URL, not a blob: one. The site's security policy
// (backend/frontend/encore.service.ts) lets pictures load only from the site,
// data: and https:. A blob: URL was refused, so every picture failed with
// "isn't an image the browser can open" (John, Dec 2026).

const HEIC = /\.(heic|heif)$/i;
const TIFF = /\.(tiff?)$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|bmp|avif|heic|heif|tiff?)$/i;

/** True for a picture, even one Windows gives no type for (an iPhone .heic, say). */
export function isPictureFile(file: File): boolean {
  return file.type.startsWith("image/") || (!file.type && PICTURE.test(file.name));
}

/** What to tell someone when their browser can't open the picture. */
export function unreadablePictureMessage(file: File): string {
  const tip = "Take a screenshot of it and paste that in (on a PC: Windows key + Shift + S, then Ctrl + V).";
  if (/image\/hei[cf]/i.test(file.type) || HEIC.test(file.name)) {
    return `That's an iPhone photo (HEIC), which this browser can't open. ${tip} Or save it as a JPEG first.`;
  }
  if (/image\/tiff/i.test(file.type) || TIFF.test(file.name)) {
    return `That's a TIFF scan, which this browser can't open. ${tip}`;
  }
  return `This browser can't open that picture. ${tip}`;
}

/** The file as a data: URL. */
export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Couldn't read that file. Try choosing it again."));
    r.readAsDataURL(file);
  });
}

/** The picture, loaded and ready to draw, with the data: URL it came from. */
export async function loadImageFile(file: File): Promise<{ img: HTMLImageElement; dataUrl: string }> {
  const dataUrl = await readAsDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error(unreadablePictureMessage(file)));
    i.src = dataUrl;
  });
  if (!img.naturalWidth || !img.naturalHeight) throw new Error(unreadablePictureMessage(file));
  return { img, dataUrl };
}

import { describe, expect, it } from "vitest";
import { isPictureFile, unreadablePictureMessage } from "./loadImage";

const file = (name: string, type: string) => new File([new Uint8Array([1, 2, 3])], name, { type });

describe("isPictureFile", () => {
  it("takes anything the browser calls a picture", () => {
    expect(isPictureFile(file("image.png", "image/png"))).toBe(true);
    expect(isPictureFile(file("Screenshot", "image/jpeg"))).toBe(true);
  });
  it("takes an iPhone photo that Windows gives no type", () => {
    expect(isPictureFile(file("IMG_0412.HEIC", ""))).toBe(true);
    expect(isPictureFile(file("scan.tif", ""))).toBe(true);
  });
  it("leaves other files alone", () => {
    expect(isPictureFile(file("inspections.pdf", "application/pdf"))).toBe(false);
    expect(isPictureFile(file("notes.txt", ""))).toBe(false);
  });
});

describe("unreadablePictureMessage", () => {
  it("names HEIC and TIFF, and says what to do instead", () => {
    expect(unreadablePictureMessage(file("IMG_0412.HEIC", ""))).toMatch(/iPhone photo \(HEIC\).*screenshot/);
    expect(unreadablePictureMessage(file("photo", "image/heif"))).toMatch(/HEIC/);
    expect(unreadablePictureMessage(file("scan.tiff", "image/tiff"))).toMatch(/TIFF scan.*screenshot/);
    expect(unreadablePictureMessage(file("odd.png", "image/png"))).toMatch(/can't open that picture.*Windows key \+ Shift \+ S/);
  });
});

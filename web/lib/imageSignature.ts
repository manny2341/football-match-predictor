/**
 * What an uploaded image really is, read from its first bytes.
 *
 * The slip scanner accepted whatever type the browser declared, so a file
 * named and labelled "image/png" was forwarded to the AI processor whatever
 * it held (docs/security/05-launch-checklist.md S-7, 24 Nov 2026). These are
 * the published signatures of the three formats the scanner takes:
 *   JPEG  FF D8 FF
 *   PNG   89 50 4E 47 0D 0A 1A 0A
 *   WebP  "RIFF" <4 bytes> "WEBP"
 *
 * No imports, so the node unit tests can load it directly.
 */
export type SniffedImage = "image/jpeg" | "image/png" | "image/webp";

export function sniffImageType(bytes: Uint8Array): SniffedImage | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((b, i) => bytes[i] === b)) {
    return "image/png";
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

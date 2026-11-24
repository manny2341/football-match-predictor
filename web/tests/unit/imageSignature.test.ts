import assert from "node:assert/strict";
import test from "node:test";

import { sniffImageType } from "../../lib/imageSignature.ts";

const bytes = (...xs: number[]) => new Uint8Array(xs);
const text = (s: string) => new TextEncoder().encode(s);

test("recognises the three formats the scanner accepts by their first bytes", () => {
  assert.equal(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)), "image/jpeg");
  assert.equal(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)), "image/png");
  const webp = new Uint8Array([...text("RIFF"), 1, 2, 3, 4, ...text("WEBPVP8 ")]);
  assert.equal(sniffImageType(webp), "image/webp");
});

test("anything else is not an image the scanner takes, whatever its label says", () => {
  assert.equal(sniffImageType(text("<svg xmlns='http://www.w3.org/2000/svg'></svg>")), null);
  assert.equal(sniffImageType(text("%PDF-1.7")), null);
  assert.equal(sniffImageType(text("GIF89a")), null);
  assert.equal(sniffImageType(text("RIFF\0\0\0\0WAVEfmt ")), null);
  assert.equal(sniffImageType(bytes(0xff, 0xd8)), null);
  assert.equal(sniffImageType(new Uint8Array()), null);
});

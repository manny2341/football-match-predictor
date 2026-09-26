import { decodePickToken, type SharePick } from "@/lib/shareLink";

const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function secret(): string | null {
  const configured = process.env.BANKERAI_SHARE_SECRET?.trim();
  if (configured && configured.length >= 32) return configured;
  if (process.env.NODE_ENV !== "production") return "bankerai-local-share-secret-change-me";
  return null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function keyFor(value: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(value),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signPickToken(token: string): Promise<string | null> {
  const value = secret();
  if (!value || !decodePickToken(token)) return null;
  const signature = await crypto.subtle.sign("HMAC", await keyFor(value), new TextEncoder().encode(token));
  return `${token}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function decodeVerifiedPickParam(value: string): Promise<SharePick | null> {
  if (!value || value.length > 2100) return null;
  const separator = value.lastIndexOf(".");
  if (separator <= 0) return null;
  const token = value.slice(0, separator);
  const supplied = value.slice(separator + 1);
  const configured = secret();
  const pick = decodePickToken(token);
  if (!configured || !SIGNATURE_PATTERN.test(supplied) || !pick) return null;
  const expectedBytes = await crypto.subtle.sign(
    "HMAC", await keyFor(configured), new TextEncoder().encode(token),
  );
  const expected = bytesToBase64Url(new Uint8Array(expectedBytes));
  // Both strings have a fixed 43-character shape. Accumulate every mismatch
  // instead of returning on the first one so signature prefixes do not leak
  // through comparison timing in either the Node or Edge runtime.
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
  }
  return difference === 0 ? pick : null;
}

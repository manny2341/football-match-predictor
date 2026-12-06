import { createHmac } from "node:crypto";

/**
 * Proof that an API request comes from this site's own server render, so the
 * API's per-address rate limit (api/main.py _client_ip) leaves it alone.
 * Vercel renders pages from a few shared addresses at up to ~110 API calls a
 * minute each, which a per-address limit would otherwise throttle.
 *
 * Derived from ADMIN_TOKEN, which both sides already hold; the token itself
 * is never sent. Server-only: never import this from a "use client" file.
 */
let proof: string | null | undefined;

export function serverRenderHeaders(): Record<string, string> {
  if (proof === undefined) {
    const token = process.env.ADMIN_TOKEN?.trim();
    proof = token
      ? createHmac("sha256", token).update("bankerai-ssr-rate-limit-v1").digest("hex")
      : null;
  }
  return proof ? { "x-bankerai-server": proof } : {};
}

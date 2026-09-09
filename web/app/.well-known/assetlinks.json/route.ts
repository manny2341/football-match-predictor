import { NextResponse } from "next/server";

/**
 * Digital Asset Links — proves bankerai.ng and the Android app belong to the
 * same owner. Chrome fetches this when the TWA launches; if it does not
 * verify, the app still opens but with a browser URL bar across the top,
 * which is the classic broken-TWA look.
 *
 * Served from a route rather than a static file because the fingerprint that
 * matters is not known until after the first Play upload. Play App Signing
 * means Google holds the real signing key: the local keystore is only an
 * UPLOAD key, and pasting its fingerprint here is the most common reason a
 * TWA never verifies. The value to use comes from
 * Play Console → Setup → App integrity → App signing key certificate.
 *
 * ANDROID_CERT_FINGERPRINTS accepts a comma-separated list, because during
 * rollout both certificates are legitimately in play — the upload key for
 * local test builds, the Play signing key for anything installed from the
 * store. Listing both is normal and lets you verify a sideloaded debug build
 * without breaking the released one.
 *
 * Format: uppercase hex, colon-separated, e.g. "AB:CD:12:…".
 */
export const dynamic = "force-dynamic";

const PACKAGE_NAME = process.env.ANDROID_PACKAGE_NAME || "ng.bankerai.app";

function fingerprints(): string[] {
  return (process.env.ANDROID_CERT_FINGERPRINTS || "")
    .split(",")
    .map((f) => f.trim().toUpperCase())
    .filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f));
}

export function GET() {
  const certs = fingerprints();

  // An empty array is valid JSON and verifies nothing, which is the honest
  // state before the first upload. Returning a malformed or placeholder
  // fingerprint would look configured while silently failing.
  const body = certs.length
    ? [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: PACKAGE_NAME,
            sha256_cert_fingerprints: certs,
          },
        },
      ]
    : [];

  return new NextResponse(JSON.stringify(body, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      // Chrome caches this; keep it short while fingerprints are being added.
      "Cache-Control": "public, max-age=300",
    },
  });
}

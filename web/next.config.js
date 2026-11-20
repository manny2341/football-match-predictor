const path = require("path");
const { buildContentSecurityPolicy, reportingEndpoints } = require("./csp.config");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Trace from the repository root, never wider and never narrower.
  //
  // Wider: the developer home directory also has a package-lock.json, and
  // without an explicit boundary Next would treat it as the monorepo root.
  //
  // Narrower (web/ itself) broke production on 14 Nov 2026. Vercel now
  // installs from the root npm workspace, so next lives in the root
  // node_modules. Tracing from web/ left next/dist/compiled/source-map out of
  // the server bundle, and every server-rendered route (/picks,
  // /predictions/*, match pages, cron routes) crashed at launch with
  // "Cannot find module". The web code also imports ../shared.
  outputFileTracingRoot: path.join(__dirname, ".."),
  experimental: {
    // Reduce cold-start on Vercel
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self), browsing-topics=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
          // Report-only until the reports show nothing legitimate is
          // blocked; then rename to Content-Security-Policy (csp.config.js).
          { key: "Content-Security-Policy-Report-Only", value: buildContentSecurityPolicy() },
          { key: "Reporting-Endpoints", value: reportingEndpoints() },
        ],
      },
    ];
  },
};

module.exports = nextConfig;

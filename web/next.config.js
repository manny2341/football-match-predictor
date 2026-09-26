/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The developer home directory also contains a package-lock.json. Without
  // an explicit boundary Next treats that parent as the monorepo root and
  // traces files outside this project into production builds.
  outputFileTracingRoot: __dirname,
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
        ],
      },
    ];
  },
};

module.exports = nextConfig;

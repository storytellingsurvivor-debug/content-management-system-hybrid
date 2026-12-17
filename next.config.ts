import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  allowedDevOrigins: ["10.10.1.211"],
  // The GA4 client (Web Analytics) loads its protobuf descriptors from disk
  // at runtime; keep it out of the server bundle and require it natively.
  serverExternalPackages: ["@google-analytics/data", "google-gax"],
  // Emit a noindex header on every response of the admin.happy-milo CMS,
  // including API/webhook routes and non-HTML responses. Scoped to this host
  // only, so the public happy-milo.com site is unaffected.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow",
          },
        ],
      },
    ];
  },
};

export default nextConfig;

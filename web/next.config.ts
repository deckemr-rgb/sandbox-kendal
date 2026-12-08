import { resolve } from "node:path";
import type { NextConfig } from "next";

const backend = process.env.SANDBOX_API_URL ?? "http://127.0.0.1:3041";

const config: NextConfig = {
  distDir: process.env.SANDBOX_NEXT_DIST_DIR ?? ".next",
  assetPrefix: "/_sandbox",
  poweredByHeader: false,
  agentRules: false,
  devIndicators: false,
  turbopack: { root: resolve(__dirname, "..") },
  experimental: { proxyTimeout: 180_000 },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/_sandbox/_next/static/:path*", destination: "/_next/static/:path*" }],
      afterFiles: [{ source: "/api/:path*", destination: backend + "/:path*" }],
    };
  },
};

export default config;

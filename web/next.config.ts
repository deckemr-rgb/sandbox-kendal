import type { NextConfig } from "next";

const backend = process.env.SANDBOX_API_URL ?? "http://127.0.0.1:3041";

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: backend + "/:path*" }];
  },
};

export default config;

import type { NextConfig } from "next";

const backend = process.env.SANDBOX_API_URL ?? "http://127.0.0.1:3041";
const atlas = process.env.SANDBOX_ATLAS_URL ?? "http://127.0.0.1:3020";

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  devIndicators: false,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: backend + "/:path*" },
      { source: "/wilayah-data/kecamatan.geojson", destination: atlas + "/data/kendal-kecamatan.geojson" },
      { source: "/wilayah-data/desa.geojson", destination: atlas + "/data/kendal-desa.geojson" },
      { source: "/wilayah-data/medan.pmtiles", destination: atlas + "/dunia-kabupaten/medan/medan.pmtiles" },
    ];
  },
};

export default config;

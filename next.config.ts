import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: { "/api/places/search": ["./data/geonames-places.json.gz"] }
};

export default nextConfig;

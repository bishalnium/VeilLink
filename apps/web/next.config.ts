import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@veillink/widget", "@veillink/x402"],
  images: { unoptimized: true },
  outputFileTracingRoot: path.join(process.cwd(), "../.."),
  outputFileTracingIncludes: {
    "/api/**/*": ["./.sepolia-deployment.json"],
  },
};

export default nextConfig;

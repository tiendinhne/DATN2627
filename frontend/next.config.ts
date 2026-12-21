import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  ...(process.env.NEXT_STANDALONE === "1" && {
    output: "standalone",
    outputFileTracingRoot: path.resolve(__dirname, ".."),
    experimental: { cpus: 2 },
  }),
  // @shared/* trỏ vào backend/src/shared (ADR-024). Backend là ESM nên import tương đối ghi đuôi ".js"
  // (vd "./enums.js") nhưng file thật là .ts — webpack không tự hiểu như TypeScript, phải khai báo
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".js"],
    };
    return config;
  },
};

export default nextConfig;

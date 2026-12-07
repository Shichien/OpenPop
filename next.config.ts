import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  serverExternalPackages: ["@libsql/client"],
  turbopack: { root: process.cwd() },
  outputFileTracingExcludes: { "/*": ["./data/**/*", "./output/**/*", "./.playwright-cli/**/*", "./.env*"] },
};
export default nextConfig;

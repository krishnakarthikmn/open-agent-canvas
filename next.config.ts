import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / node-only packages stay on the server and are not bundled.
  serverExternalPackages: ["better-sqlite3", "pg", "@modelcontextprotocol/sdk"],
};

export default nextConfig;

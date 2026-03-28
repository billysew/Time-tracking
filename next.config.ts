import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["@prisma/client", "bcryptjs", "@prisma/adapter-pg", "pg"],
};

export default nextConfig;

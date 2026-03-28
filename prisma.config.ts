import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";

// Prisma 7 config — defineConfig not yet exported in this version
export default {
  schema: "prisma/schema.prisma",
  migrate: {
    async adapter(env: NodeJS.ProcessEnv) {
      return new PrismaPg({ connectionString: env["DATABASE_URL"]! });
    },
  },
};

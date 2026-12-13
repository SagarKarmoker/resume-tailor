import "dotenv/config";

import { defineConfig as ormConfig } from "@prisma/orm-mongo/config";
import { definePrismaConfig } from "prisma/config";

/**
 * Prisma 8 CLI configuration (ADR-0010).
 *
 * `prisma contract emit` reads only the contract; `prisma db update` needs DATABASE_URL and
 * an explicitly reachable MongoDB 8 replica set.
 */
export default definePrismaConfig({
  orm: ormConfig({
    contract: "./prisma/schema.prisma",
    db: {
      connection: process.env["DATABASE_URL"] ?? "",
    },
  }),
});

/**
 * Runs on every deploy. Only creates the first Super Admin (from SEED_ADMIN_* env vars) when no
 * Super Admin exists. It never creates products, prices, branches or sales: the owner enters real data.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "../src/generated/prisma/client";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  if (await db.user.count({ where: { role: "SUPER_ADMIN" } })) {
    console.log("Seed: Super Admin exists, nothing to do.");
    return;
  }
  const username = process.env.SEED_ADMIN_USERNAME?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!username || !password || password.length < 12) {
    throw new Error("No Super Admin yet. Set SEED_ADMIN_USERNAME and SEED_ADMIN_PASSWORD (12+ characters) for the first deploy.");
  }
  await db.user.create({
    data: {
      username,
      name: process.env.SEED_ADMIN_NAME?.trim() || "Owner",
      role: "SUPER_ADMIN",
      passwordHash: await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      mustChangePassword: true,
    },
  });
  console.log(`Seed: Super Admin "${username}" created. Change the password at first sign-in.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

/**
 * Optional seed data for local / Docker Postgres.
 *
 * Why a seed script exists:
 * - Gives the Phase 9 UI something to list before users create orders manually.
 * - Demonstrates valid enum values and relations without going through HTTP yet.
 *
 * Run (from `backend/` with DATABASE_URL set):
 *   npx prisma db seed
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // Idempotent-ish seed: skip if we already have demo orders (simple count check).
  const existing = await prisma.order.count();
  if (existing > 0) {
    console.log("[seed] orders already present; skipping");
    return;
  }

  const orderA = await prisma.order.create({
    data: {
      status: "PENDING",
      amountCents: 1299,
    },
  });

  const orderB = await prisma.order.create({
    data: {
      status: "PENDING",
      amountCents: 499,
    },
  });

  await prisma.payment.create({
    data: {
      orderId: orderA.id,
      status: "PENDING",
    },
  });

  console.log("[seed] created demo orders", orderA.id, orderB.id);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

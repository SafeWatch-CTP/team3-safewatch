// Seed script: creates the demo user and starter data.
// Safe to re-run once the data model exists.
// Run via: pnpm db:seed

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prisma } from "@project/db";
import { loadDispatchCalls, type DispatchCall } from "./dispatch-csv";

// A fixture user for local work and the starter rows below. Nothing hands it
// out any more: currentUserId() reads the Auth.js session, so a signed-in
// GitHub account owns its own rows and will not see this user's.
const DEMO_USER_ID = "demo-user";

const CALLS_CSV = fileURLToPath(new URL("./data/ny-dispatch-calls.csv", import.meta.url));

// Marks every row this script owns, so re-seeding can replace them without
// touching anything the live ingest workers wrote.
const SEED_SOURCE = "DEMO_CAD";

const MINUTE = 60_000;

/**
 * Severities that read as still unfolding. A call from three minutes ago is
 * ACTIVE; an old low-severity one has had time to be looked at and closed.
 */
function statusFor(call: DispatchCall) {
  if (call.minutesAgo < 30) return "ACTIVE";
  if (call.severity === "LOW" && call.minutesAgo > 120) return "RESOLVED";
  return "INVESTIGATING";
}

async function seedDispatchCalls() {
  const calls = loadDispatchCalls(readFileSync(CALLS_CSV, "utf8"));
  const now = Date.now();

  // Deleting by source first keeps re-seeding idempotent without relying on
  // upsert: the updates cascade, so timelines never accumulate duplicates.
  const { count: removed } = await prisma.incident.deleteMany({ where: { source: SEED_SOURCE } });

  for (const call of calls) {
    const createdAt = new Date(now - call.minutesAgo * MINUTE);
    const status = statusFor(call);

    await prisma.incident.create({
      data: {
        externalId: call.externalId,
        source: SEED_SOURCE,
        title: `${call.label} - ${call.address}`,
        description: call.transcript,
        category: call.category,
        severity: call.severity,
        status,
        latitude: call.latitude,
        longitude: call.longitude,
        address: `${call.address}, ${call.locality.replace(/_/g, " ")}`,
        createdAt,
        resolvedAt: status === "RESOLVED" ? new Date(now - (call.minutesAgo - 15) * MINUTE) : null,
        updates: {
          create: call.updates.map((update) => ({
            message: update.message,
            createdAt: new Date(createdAt.getTime() + update.minutesAfter * MINUTE),
          })),
        },
      },
    });
  }

  const updates = calls.reduce((total, call) => total + call.updates.length, 0);
  console.log(
    `seed: ${calls.length} dispatch incidents with ${updates} timeline updates (replaced ${removed})`
  );
}

async function main() {
  // The demo user stands in for an account that answered the date-of-birth
  // question; set on update too, so a database seeded before the column existed
  // doesn't send it to /signup.
  const ageScreenedAt = new Date();
  const user = await prisma.user.upsert({
    where: { id: DEMO_USER_ID },
    update: { ageScreenedAt },
    create: {
      id: DEMO_USER_ID,
      email: "demo@safewatch.local",
      phoneNumber: "5555550100",
      ageScreenedAt,
    },
  });

  console.log(`seed: demo user ready (${user.id})`);

  await seedDispatchCalls();
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

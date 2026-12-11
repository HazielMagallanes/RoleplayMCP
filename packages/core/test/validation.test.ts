import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { uuidv7 } from "uuidv7";
import { createDatabase, type DatabaseHandle } from "../src/db/client.js";
import { events } from "../src/db/schema.js";
import {
  createCampaign,
  getRecentEvents,
  isDatabaseBusy,
  setWorldSection,
  setWorldTime,
  type AppError,
} from "../src/index.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;
let second: DatabaseHandle;

beforeAll(async () => {
  testDb = await startTestDatabase();
  second = createDatabase(testDb.connectionString, { max: 5 });
}, 120_000);

afterAll(async () => {
  await second.close();
  await testDb.stop();
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

describe("write conflicts", () => {
  it("maps a world-section key collision to a conflict", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "World Crown" });
    const first = await setWorldSection(testDb.handle.db, {
      campaign: campaign.id,
      title: "Alpha",
      content: "First",
    });
    const second = await setWorldSection(testDb.handle.db, {
      campaign: campaign.id,
      title: "Beta",
      content: "Second",
    });

    const error = await setWorldSection(testDb.handle.db, {
      campaign: campaign.id,
      id: second.id,
      key: first.key,
      title: "Beta",
      content: "Renamed",
    }).catch((caught: unknown) => caught);

    expect((error as AppError).code).toBe("CONFLICT");
  });

  it("retries a concurrent campaign slug collision", async () => {
    const results = await Promise.allSettled([
      createCampaign(testDb.handle.db, { name: "Same Name" }),
      createCampaign(second.db, { name: "Same Name" }),
    ]);
    const fulfilled = results.filter(
      (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof createCampaign>>> =>
        result.status === "fulfilled",
    );
    expect(fulfilled).toHaveLength(2);
    expect(new Set(fulfilled.map((result) => result.value.slug)).size).toBe(2);
  });

  it("orders recent events by id when timestamps match", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Event Crown" });
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    const ids = [uuidv7(), uuidv7(), uuidv7()].sort();
    await testDb.handle.db.insert(events).values(
      ids.map((id, index) => ({
        id,
        campaignId: campaign.id,
        kind: "scene" as const,
        title: `Event ${index}`,
        summary: "Same timestamp",
        createdAt,
        updatedAt: createdAt,
      })),
    );

    const recent = await getRecentEvents(testDb.handle.db, campaign.id, 10);
    expect(recent.map((event) => event.id)).toEqual([...ids].sort().reverse());
  });

  it("keeps absolute world time updates available after a turn", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Time Crown" });
    const updated = await setWorldTime(testDb.handle.db, {
      campaign: campaign.id,
      worldYear: 42,
      worldDateLabel: "Late Frost",
    });
    expect(updated.worldYear).toBe(42);
  });

  it("recognizes PostgreSQL lock and statement timeouts", () => {
    expect(isDatabaseBusy({ code: "55P03" })).toBe(true);
    expect(isDatabaseBusy({ cause: { code: "57014" } })).toBe(true);
    expect(isDatabaseBusy({ code: "23505" })).toBe(false);
    expect(isDatabaseBusy(new Error("nope"))).toBe(false);
  });
});

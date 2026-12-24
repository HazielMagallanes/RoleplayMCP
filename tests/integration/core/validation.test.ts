import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createCampaign,
  createDatabase,
  events,
  getRecentEvents,
  isDatabaseBusy,
  setWorldSection,
  setWorldTime,
  type AppError,
} from "@roleplay/core";

import {
  openSecondConnection,
  openSuiteDatabase,
  type SuiteDatabase,
} from "../../support/database.js";
import type { DatabaseHandle } from "@roleplay/core";
let suite: SuiteDatabase;
let second: DatabaseHandle;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  second = openSecondConnection(suite.connectionString);
});

afterAll(async () => {
  await second.close();
  await suite.close();
});

beforeEach(async () => {
  await suite.reset();
}, 30_000);

describe("write conflicts", () => {
  it("maps a world-section key collision to a conflict", async () => {
    const campaign = await createCampaign(suite.handle.db, { name: "World Crown" });
    const first = await setWorldSection(suite.handle.db, {
      campaign: campaign.id,
      title: "Alpha",
      content: "First",
    });
    const second = await setWorldSection(suite.handle.db, {
      campaign: campaign.id,
      title: "Beta",
      content: "Second",
    });

    const error = await setWorldSection(suite.handle.db, {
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
      createCampaign(suite.handle.db, { name: "Same Name" }),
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
    const campaign = await createCampaign(suite.handle.db, { name: "Event Crown" });
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    const ids = [
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ].sort();
    await suite.handle.db.insert(events).values(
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

    const recent = await getRecentEvents(suite.handle.db, campaign.id, 10);
    expect(recent.map((event) => event.id)).toEqual([...ids].sort().reverse());
  });

  it("keeps absolute world time updates available after a turn", async () => {
    const campaign = await createCampaign(suite.handle.db, { name: "Time Crown" });
    const updated = await setWorldTime(suite.handle.db, {
      campaign: campaign.id,
      worldYear: 42,
      worldDateLabel: "Late Frost",
    });
    expect(updated.worldYear).toBe(42);
  });

  it("creates a database handle with defaults and verifies connectivity", async () => {
    const handle = createDatabase(suite.connectionString);
    await handle.check();
    await handle.close();
  });

  it("recognizes PostgreSQL lock and statement timeouts", () => {
    expect(isDatabaseBusy({ code: "55P03" })).toBe(true);
    expect(isDatabaseBusy({ cause: { code: "57014" } })).toBe(true);
    expect(isDatabaseBusy({ code: "23505" })).toBe(false);
    expect(isDatabaseBusy(new Error("nope"))).toBe(false);
  });
});

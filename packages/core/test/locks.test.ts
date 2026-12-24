import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCampaign } from "../src/index.js";
import { lockCampaign } from "../src/db/locks.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await testDb.stop();
}, 60_000);

describe("campaign locks", () => {
  it("locks an existing campaign and rejects a missing one", async () => {
    const db = testDb.handle.db;
    const campaign = await createCampaign(db, { name: "Locked Crown" });
    await expect(
      db.transaction(async (tx) => {
        await lockCampaign(tx, campaign.id);
      }),
    ).resolves.toBeUndefined();
    await expect(
      db.transaction((tx) => lockCampaign(tx, "00000000-0000-4000-8000-000000000000")),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

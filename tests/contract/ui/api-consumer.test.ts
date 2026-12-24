import {
  createFaction,
  createItem,
  createSkill,
  recordEvent,
  setWorldSection,
} from "@roleplay/core";
import {
  ApiError,
  getCampaignMeta,
  getCampaignOverview,
  getCharacter,
  getFaction,
  getWorld,
  listCampaigns,
  listCharacters,
  listEvents,
  listFactions,
  listItems,
  listSkills,
  updateSettings,
  updateTheme,
} from "@roleplay/ui/api";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../../support/database.js";
import { campaignWithPlayerFixture } from "../../support/fixtures.js";
import { createSuiteApp, type SuiteApp } from "../../support/web-app.js";

let suite: SuiteDatabase;
let web: SuiteApp;
let slug: string;
let playerCharacterId: string;
let factionId: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  web = await createSuiteApp(suite.handle.db);
});

afterAll(async () => {
  await web.close();
  await suite.close();
});

beforeEach(async () => {
  await suite.reset();
  const { campaign, pc } = await campaignWithPlayerFixture(suite.handle.db, {
    campaign: { name: "Consumer Crown" },
  });
  slug = campaign.slug;
  playerCharacterId = pc.id;
  const faction = await createFaction(suite.handle.db, {
    campaign: campaign.id,
    name: "Harbor Guild",
  });
  factionId = faction.id;
  await createItem(suite.handle.db, { campaign: campaign.id, name: "Guild token" });
  await createSkill(suite.handle.db, { campaign: campaign.id, name: "Shadowstep" });
  await recordEvent(suite.handle.db, {
    campaign: campaign.id,
    title: "A favor at the docks",
    summary: "A compact event.",
    participants: [pc.name],
    factions: [faction.name],
  });
  await setWorldSection(suite.handle.db, {
    campaign: campaign.id,
    title: "Current situation",
    content: "The docks are flooded.",
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function connectUiToApp(): string[] {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(path);
    return web.app.request(path, init);
  });
  return calls;
}

describe("UI client against the real HTTP API", () => {
  it("parses every campaign read model from live server output", async () => {
    const calls = connectUiToApp();

    const campaigns = await listCampaigns();
    expect(campaigns.campaigns.map((campaign) => campaign.slug)).toContain(slug);

    const overview = await getCampaignOverview(slug);
    expect(overview.campaign.slug).toBe(slug);

    const meta = await getCampaignMeta(slug);
    expect(meta.slug).toBe(slug);

    const characters = await listCharacters(slug);
    expect(characters.items.map((character) => character.id)).toContain(playerCharacterId);

    const character = await getCharacter(slug, playerCharacterId);
    expect(character.character.id).toBe(playerCharacterId);

    const items = await listItems(slug);
    expect(items.items.map((item) => item.name)).toContain("Guild token");

    const skills = await listSkills(slug);
    expect(skills.items.map((skill) => skill.name)).toContain("Shadowstep");

    const factions = await listFactions(slug);
    expect(factions.items.map((faction) => faction.id)).toContain(factionId);

    const faction = await getFaction(slug, factionId);
    expect(faction.faction.id).toBe(factionId);
    expect(faction.events.length).toBeGreaterThan(0);

    const events = await listEvents(slug);
    expect(events.items.length).toBeGreaterThan(0);

    const world = await getWorld(slug);
    expect(world.sections.map((section) => section.title)).toContain("Current situation");

    expect(calls).toHaveLength(11);
  });

  it("parses mutations and keeps the UI request bodies compatible with the server", async () => {
    connectUiToApp();
    const themed = await updateTheme(slug, { preset: "ember" });
    expect(themed.campaign.theme.preset).toBe("ember");

    const settings = await updateSettings(slug, { autoImagesEnabled: false });
    expect(settings.campaign.autoImagesEnabled).toBe(false);

    const hosts = await updateSettings(slug, {
      imageAllowedHosts: ["cdn.example.com", "*.images.example.org"],
    });
    expect(hosts.campaign.imageAllowedHosts).toEqual(["cdn.example.com", "*.images.example.org"]);
  });

  it("maps a server error envelope to a typed ApiError without swallowing candidates", async () => {
    connectUiToApp();
    const error = await getCharacter(slug, "missing-character").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("reports schema drift as INVALID_RESPONSE instead of passing unknown data to the UI", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(JSON.stringify({ campaigns: [{ unexpected: true }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const error = await listCampaigns().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 200, code: "INVALID_RESPONSE" });
  });
});

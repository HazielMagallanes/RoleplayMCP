import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, loadEnvFiles } from "../src/config.js";

const TOKEN = "test-token-that-is-long-enough-32chars";

describe("config", () => {
  it("normalizes proxy hosts and exact origins", () => {
    const config = loadConfig({
      ROLEPLAY_WEB_HOST: "127.0.0.1",
      ROLEPLAY_ALLOWED_HOSTS: "Codex.Example:443",
      ROLEPLAY_ALLOWED_ORIGINS: "https://Codex.Example:443/",
    } as NodeJS.ProcessEnv);

    expect(config.allowedHosts).toEqual(["codex.example"]);
    expect(config.allowedOrigins).toEqual(["https://codex.example"]);
  });

  it("requires a token when binding a specific non-loopback host", () => {
    expect(() =>
      loadConfig({
        ROLEPLAY_WEB_HOST: "192.168.1.10",
      } as NodeJS.ProcessEnv),
    ).toThrow(/ROLEPLAY_API_TOKEN/);

    const config = loadConfig({
      ROLEPLAY_WEB_HOST: "192.168.1.10",
      ROLEPLAY_API_TOKEN: TOKEN,
    } as NodeJS.ProcessEnv);
    expect(config.apiToken).toBe(TOKEN);
  });

  it("trims the API token, rejects blanks and enforces a minimum strength", () => {
    expect(loadConfig({ ROLEPLAY_API_TOKEN: `  ${TOKEN}  ` } as NodeJS.ProcessEnv).apiToken).toBe(
      TOKEN,
    );
    expect(loadConfig({ ROLEPLAY_API_TOKEN: "   " } as NodeJS.ProcessEnv).apiToken).toBeUndefined();
    expect(() => loadConfig({ ROLEPLAY_API_TOKEN: "short" } as NodeJS.ProcessEnv)).toThrow(
      /at least 32 characters/,
    );
  });

  it("normalizes the agent image host allowlist", () => {
    const config = loadConfig({
      ROLEPLAY_IMAGE_ALLOWED_HOSTS: "cdn.example.com, *.images.example.com",
    } as NodeJS.ProcessEnv);
    expect(config.imageAllowedHosts).toEqual(["cdn.example.com", "*.images.example.com"]);
    expect(() =>
      loadConfig({
        ROLEPLAY_IMAGE_ALLOWED_HOSTS: "https://evil.example/path",
      } as NodeJS.ProcessEnv),
    ).toThrow(/ROLEPLAY_IMAGE_ALLOWED_HOSTS/);
  });

  it("parses trusted-proxy hops with a safe default", () => {
    expect(loadConfig({} as NodeJS.ProcessEnv).trustProxyHops).toBe(1);
    expect(loadConfig({ ROLEPLAY_TRUST_PROXY_HOPS: "2" } as NodeJS.ProcessEnv).trustProxyHops).toBe(
      2,
    );
    expect(() => loadConfig({ ROLEPLAY_TRUST_PROXY_HOPS: "0" } as NodeJS.ProcessEnv)).toThrow();
  });

  it("requires an explicit opt-in for an unauthenticated wildcard bind", () => {
    expect(() => loadConfig({ ROLEPLAY_WEB_HOST: "0.0.0.0" } as NodeJS.ProcessEnv)).toThrow(
      /ROLEPLAY_ALLOW_INSECURE_WILDCARD/,
    );

    const config = loadConfig({
      ROLEPLAY_WEB_HOST: "0.0.0.0",
      ROLEPLAY_ALLOW_INSECURE_WILDCARD: "true",
    } as NodeJS.ProcessEnv);
    expect(config.webHost).toBe("0.0.0.0");
    expect(config.allowInsecureWildcard).toBe(true);
  });
});

describe("configuration edge branches", () => {
  it("loads the first available .env file from a project root and tolerates none", async () => {
    const root = await mkdtemp(join(tmpdir(), "roleplay-env-"));
    const nested = join(root, "a", "b");
    try {
      await mkdir(nested, { recursive: true });
      await writeFile(join(root, "pnpm-workspace.yaml"), "packages: []\n");
      await writeFile(join(root, ".env"), "ROLEPLAY_CONFIG_TEST_VALUE=loaded\n");
      const key = "ROLEPLAY_CONFIG_TEST_VALUE";
      delete process.env[key];
      loadEnvFiles(nested);
      expect(process.env[key]).toBe("loaded");
      delete process.env[key];
    } finally {
      await rm(root, { recursive: true, force: true });
    }
    loadEnvFiles();
  });

  it("falls back cleanly when a directory tree has no workspace marker", async () => {
    const start = await mkdtemp(join(tmpdir(), "roleplay-no-workspace-"));
    try {
      const nested = join(start, "a", "b");
      await mkdir(nested, { recursive: true });
      expect(() => loadEnvFiles(nested)).not.toThrow();
    } finally {
      await rm(start, { recursive: true, force: true });
    }
  });

  it("parses optional defaults, blank entries and bracketed hosts", () => {
    const config = loadConfig({
      ROLEPLAY_WEB_HOST: "[::1]",
      ROLEPLAY_DEFAULT_CAMPAIGN: "demo",
      ROLEPLAY_TRUST_PROXY: "true",
      ROLEPLAY_ALLOWED_HOSTS: " , Codex.Example, ",
      ROLEPLAY_ALLOWED_ORIGINS: " , https://Codex.Example:8443/path ",
      ROLEPLAY_IMAGE_ALLOWED_HOSTS: " , CDN.Example, *.IMG.Example ",
    } as NodeJS.ProcessEnv);
    expect(config).toMatchObject({
      webHost: "[::1]",
      defaultCampaign: "demo",
      trustProxy: true,
      allowedHosts: ["codex.example"],
      allowedOrigins: ["https://codex.example:8443"],
      imageAllowedHosts: ["cdn.example", "*.img.example"],
    });
    expect(
      loadConfig({
        ROLEPLAY_WEB_HOST: "::",
        ROLEPLAY_ALLOW_INSECURE_WILDCARD: "true",
      } as NodeJS.ProcessEnv).allowInsecureWildcard,
    ).toBe(true);
    expect(
      loadConfig({ ROLEPLAY_WEB_HOST: "localhost" } as NodeJS.ProcessEnv).apiToken,
    ).toBeUndefined();
  });

  it("rejects malformed host, origin and image host entries", () => {
    expect(() => loadConfig({ ROLEPLAY_ALLOWED_HOSTS: "bad host" } as NodeJS.ProcessEnv)).toThrow(
      /Invalid ROLEPLAY_ALLOWED_HOSTS/,
    );
    expect(() =>
      loadConfig({ ROLEPLAY_ALLOWED_ORIGINS: "ftp://example.test" } as NodeJS.ProcessEnv),
    ).toThrow(/only http\/https/);
    expect(() =>
      loadConfig({ ROLEPLAY_ALLOWED_ORIGINS: "not a url" } as NodeJS.ProcessEnv),
    ).toThrow(/Invalid ROLEPLAY_ALLOWED_ORIGINS/);
    for (const value of [
      "*",
      "foo..bar.test",
      ".leading.test",
      "leading.test.",
      "bad host",
      "a".repeat(254),
    ]) {
      expect(() =>
        loadConfig({ ROLEPLAY_IMAGE_ALLOWED_HOSTS: value } as NodeJS.ProcessEnv),
      ).toThrow(/Invalid ROLEPLAY_IMAGE_ALLOWED_HOSTS/);
    }
  });
});

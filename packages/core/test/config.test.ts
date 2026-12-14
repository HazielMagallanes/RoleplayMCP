import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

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

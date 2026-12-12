import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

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
      ROLEPLAY_API_TOKEN: "secret",
    } as NodeJS.ProcessEnv);
    expect(config.apiToken).toBe("secret");
  });

  it("trims the API token and treats blank values as unset", () => {
    expect(loadConfig({ ROLEPLAY_API_TOKEN: "  secret  " } as NodeJS.ProcessEnv).apiToken).toBe(
      "secret",
    );
    expect(loadConfig({ ROLEPLAY_API_TOKEN: "   " } as NodeJS.ProcessEnv).apiToken).toBeUndefined();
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

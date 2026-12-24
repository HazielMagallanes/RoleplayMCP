import { afterEach, describe, expect, it, vi } from "vitest";

const originalLanguage = Object.getOwnPropertyDescriptor(window.navigator, "language");

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  localStorage.clear();
  document.documentElement.lang = "";
  if (originalLanguage) Object.defineProperty(window.navigator, "language", originalLanguage);
});

describe("i18n initialization and switching", () => {
  it("uses Spanish from the browser language when nothing is stored", async () => {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: "es-AR",
    });
    vi.resetModules();
    const mod = await import("../src/i18n/index");
    expect(mod.default.language).toBe("es");
    expect(document.documentElement.lang).toBe("es");
  });

  it("prefers a supported stored language", async () => {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: "es-AR",
    });
    localStorage.setItem("roleplay.lang", "en");
    vi.resetModules();
    let mod = await import("../src/i18n/index");
    expect(mod.default.language).toBe("en");
    expect(localStorage.getItem("roleplay.lang")).toBe("en");

    localStorage.setItem("roleplay.lang", "es");
    vi.resetModules();
    mod = await import("../src/i18n/index");
    expect(mod.default.language).toBe("es");
  });

  it("continues when reading storage fails", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      value: "en-US",
    });
    vi.resetModules();
    const mod = await import("../src/i18n/index");
    expect(mod.default.language).toBe("en");
  });

  it("persists language changes and keeps working when storage writes fail", async () => {
    vi.resetModules();
    const mod = await import("../src/i18n/index");
    await mod.setLanguage("es");
    expect(localStorage.getItem("roleplay.lang")).toBe("es");
    expect(document.documentElement.lang).toBe("es");

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    await mod.setLanguage("en");
    expect(document.documentElement.lang).toBe("en");
  });
});

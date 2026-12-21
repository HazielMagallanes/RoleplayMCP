import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { Theme } from "@roleplay/contracts";
import "../src/i18n";
import { ConnectionSettings } from "../src/pages/settings/ConnectionSettings";
import { ThemeEditor } from "../src/pages/settings/ThemeEditor";
import { ThemeSidebar } from "../src/pages/settings/ThemeSidebar";
import * as api from "@/lib/api";
import { campaignDetail, campaignShell } from "./fixtures";
import { renderWithProviders } from "./helpers";

vi.mock("@/lib/api", () => ({
  createSession: vi.fn(),
  clearSession: vi.fn(),
  updateSettings: vi.fn(),
  updateTheme: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.createSession).mockResolvedValue(undefined);
  vi.mocked(api.clearSession).mockResolvedValue(undefined);
  vi.mocked(api.updateSettings).mockResolvedValue({ campaign: campaignDetail });
  vi.mocked(api.updateTheme).mockResolvedValue({ campaign: campaignDetail });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ConnectionSettings", () => {
  it("saves a bearer token", async () => {
    renderWithProviders(<ConnectionSettings />);
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: " secret " } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    await waitFor(() => expect(api.createSession).toHaveBeenCalledWith("secret"));
    expect(await screen.findByText("Token saved.")).toBeInTheDocument();
  });

  it("surfaces token errors", async () => {
    vi.mocked(api.createSession).mockRejectedValue(new Error("Invalid token."));
    renderWithProviders(<ConnectionSettings />);
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid token.");
  });

  it("keeps the copy label when clipboard access fails", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    renderWithProviders(<ConnectionSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Copy config" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("mcp")));
    expect(screen.getByRole("button", { name: "Copy config" })).toBeInTheDocument();
  });

  it("does not clear the session when locking is cancelled", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithProviders(<ConnectionSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Lock codex" }));
    expect(confirm).toHaveBeenCalled();
    expect(api.clearSession).not.toHaveBeenCalled();
  });

  it("copies the stdio config", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderWithProviders(<ConnectionSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Copy config" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });
});

function ThemeEditorHarness() {
  const [theme, setTheme] = useState<Theme>(campaignDetail.theme);
  return <ThemeEditor campaign="demo" theme={theme} onThemeChange={setTheme} />;
}

describe("ThemeEditor", () => {
  it("applies presets and saves display font, body font and texture choices", async () => {
    renderWithProviders(<ThemeEditorHarness />);
    fireEvent.change(screen.getByLabelText("Preset"), { target: { value: "ember" } });
    fireEvent.change(screen.getByLabelText("Display font"), { target: { value: "fraunces" } });
    fireEvent.change(screen.getByLabelText("Body font"), { target: { value: "source-sans" } });
    fireEvent.change(screen.getByLabelText("Texture"), { target: { value: "noise" } });
    fireEvent.click(screen.getByRole("button", { name: "Save palette" }));

    await waitFor(() => expect(api.updateTheme).toHaveBeenCalledTimes(1));
    expect(api.updateTheme).toHaveBeenCalledWith(
      "demo",
      expect.objectContaining({
        preset: "ember",
        displayFont: "fraunces",
        bodyFont: "source-sans",
        texture: "noise",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Palette applied.");
  });

  it("switches to the matching light/dark preset and marks manual colors as custom", () => {
    renderWithProviders(<ThemeEditorHarness />);
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "light" } });
    expect(screen.getByLabelText("Preset")).toHaveValue("parchment");

    const textInputs = screen.getAllByLabelText("Text");
    const hexInput = textInputs[textInputs.length - 1]!;
    fireEvent.change(hexInput, { target: { value: "#123456" } });
    expect(screen.getByLabelText("Preset")).toHaveValue("custom");
  });

  it("blocks saving a palette with a contrast problem and shows the warning", () => {
    renderWithProviders(<ThemeEditorHarness />);
    const textInputs = screen.getAllByLabelText("Text");
    fireEvent.change(textInputs[textInputs.length - 1]!, { target: { value: "#101010" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/contrast problem/i);
    expect(screen.getByRole("button", { name: "Save palette" })).toBeDisabled();
  });

  it("surfaces a save failure without showing the success status", async () => {
    vi.mocked(api.updateTheme).mockRejectedValue(new Error("Theme could not be saved."));
    renderWithProviders(<ThemeEditorHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Save palette" }));
    expect(await screen.findByText("Theme could not be saved.")).toBeInTheDocument();
    expect(screen.queryByText("Palette applied.")).not.toBeInTheDocument();
  });
});

describe("ThemeSidebar", () => {
  it("toggles automatic agent art", async () => {
    renderWithProviders(
      <ThemeSidebar campaign="demo" detail={campaignShell} theme={campaignShell.theme} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Automatic art" }));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", { autoImagesEnabled: false }),
    );
  });

  it("asks before allowing any public image host", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithProviders(
      <ThemeSidebar campaign="demo" detail={campaignShell} theme={campaignShell.theme} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Allow images from any public host" }));
    expect(confirm).toHaveBeenCalledWith(
      expect.stringMatching(/private, loopback and link-local/i),
    );
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", { allowAnyImageHost: true }),
    );
  });

  it("does not allow any public host when the confirmation is cancelled", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithProviders(
      <ThemeSidebar campaign="demo" detail={campaignShell} theme={campaignShell.theme} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Allow images from any public host" }));
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it("warns while any public image host is allowed", () => {
    renderWithProviders(
      <ThemeSidebar
        campaign="demo"
        detail={{ ...campaignShell, allowAnyImageHost: true }}
        theme={campaignShell.theme}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/image host allowlist is disabled/i);
  });
});

import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { themeForPreset, type Theme } from "@roleplay/contracts";
import "../src/i18n";
import { ConnectionSettings } from "../src/pages/settings/ConnectionSettings";
import { ImagePolicySettings } from "../src/pages/settings/ImagePolicySettings";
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

  it("clears the session when saving a blank token", async () => {
    renderWithProviders(<ConnectionSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    await waitFor(() => expect(api.clearSession).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
  });

  it("uses the localized fallback for non-Error token failures", async () => {
    vi.mocked(api.createSession).mockRejectedValue("offline");
    renderWithProviders(<ConnectionSettings />);
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That token was not accepted.");
  });

  it("locks the codex after confirmation even if clearing fails", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(api.clearSession).mockRejectedValue(new Error("clear failed"));
    renderWithProviders(<ConnectionSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Lock codex" }));
    await waitFor(() => expect(api.clearSession).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  it("resets saved and copied confirmation labels when their timers fire", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    renderWithProviders(<ConnectionSettings />);
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    expect(await screen.findByText("Token saved.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Token saved.")).not.toBeInTheDocument(), {
      timeout: 3000,
    });

    fireEvent.click(screen.getByRole("button", { name: "Copy config" }));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Saved")).not.toBeInTheDocument(), {
      timeout: 3000,
    });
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
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "dark" } });
    expect(screen.getByLabelText("Preset")).toHaveValue("slate");
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "dark" } });
    expect(screen.getByLabelText("Preset")).toHaveValue("slate");
    fireEvent.change(screen.getByLabelText("Preset"), { target: { value: "custom" } });
    expect(screen.getByLabelText("Preset")).toHaveValue("custom");

    const textInputs = screen.getAllByLabelText("Text");
    fireEvent.change(textInputs[0]!, { target: { value: "#abcdef" } });
    expect(screen.getByLabelText("Preset")).toHaveValue("custom");
    fireEvent.change(textInputs[textInputs.length - 1]!, { target: { value: "#123456" } });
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

  it("uses the localized fallback for non-Error save failures", async () => {
    vi.mocked(api.updateTheme).mockRejectedValue("offline");
    renderWithProviders(<ThemeEditorHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Save palette" }));
    expect(await screen.findByText("Something went wrong.")).toBeInTheDocument();
  });

  it("shows a pending save state while the theme request is in flight", async () => {
    let resolveSave: ((value: Awaited<ReturnType<typeof api.updateTheme>>) => void) | undefined;
    vi.mocked(api.updateTheme).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    renderWithProviders(<ThemeEditorHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Save palette" }));
    expect(await screen.findByRole("button", { name: "Loading…" })).toBeDisabled();
    await act(async () => {
      resolveSave?.({ campaign: campaignDetail });
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Palette applied.");
  });

  it("replaces the saved-message timer when saving twice and clears it afterwards", async () => {
    renderWithProviders(<ThemeEditorHarness />);
    const save = screen.getByRole("button", { name: "Save palette" });
    fireEvent.click(save);
    expect(await screen.findByRole("status")).toHaveTextContent("Palette applied.");
    fireEvent.click(save);
    await waitFor(() => expect(api.updateTheme).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument(), {
      timeout: 3500,
    });
  });
});

describe("ThemeSidebar", () => {
  it("renders the preview action through theme variables without inline overrides", () => {
    const theme = themeForPreset("parchment");
    renderWithProviders(<ThemeSidebar detail={campaignShell} theme={theme} />);
    const action = screen.getByText("Sample action");
    expect(action).toHaveClass("btn", "btn-primary", "mt-4");
    expect(action).not.toHaveAttribute("style");
    expect(action.closest("section")).toHaveStyle({
      "--accent": theme.accent,
      "--accent-contrast": "#ffffff",
    });
  });

  it("renders the premise fallback when the campaign has none", () => {
    renderWithProviders(
      <ThemeSidebar detail={{ ...campaignShell, premise: null }} theme={campaignShell.theme} />,
    );
    expect(screen.getByText("The living record of your campaign.")).toBeInTheDocument();
  });
});

describe("ImagePolicySettings", () => {
  it("toggles automatic agent art", async () => {
    renderWithProviders(<ImagePolicySettings campaign="demo" detail={campaignShell} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Automatic art" }));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", { autoImagesEnabled: false }),
    );
  });

  it("renders the disabled automatic-art copy", () => {
    renderWithProviders(
      <ImagePolicySettings
        campaign="demo"
        detail={{ ...campaignShell, autoImagesEnabled: false }}
      />,
    );
    expect(screen.getByText(/Agents leave placeholders/i)).toBeInTheDocument();
  });

  it("asks before allowing any public host, allows disabling, and warns", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const first = renderWithProviders(
      <ImagePolicySettings campaign="demo" detail={campaignShell} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Allow images from any public host" }));
    expect(confirm).toHaveBeenCalledWith(
      expect.stringMatching(/private, loopback and link-local/i),
    );
    expect(api.updateSettings).not.toHaveBeenCalled();
    first.unmount();

    confirm.mockReturnValue(true);
    const second = renderWithProviders(
      <ImagePolicySettings campaign="demo" detail={campaignShell} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Allow images from any public host" }));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", { allowAnyImageHost: true }),
    );
    second.unmount();

    vi.mocked(api.updateSettings).mockClear();
    renderWithProviders(
      <ImagePolicySettings
        campaign="demo"
        detail={{ ...campaignShell, allowAnyImageHost: true }}
      />,
    );
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent(/image host allowlist is disabled/i);
    expect(warning).toHaveTextContent(/campaign host list is ignored/i);
    fireEvent.click(screen.getByRole("checkbox", { name: "Allow images from any public host" }));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", { allowAnyImageHost: false }),
    );
  });

  it("shows the empty host list and enables Add only when a host is typed", () => {
    renderWithProviders(<ImagePolicySettings campaign="demo" detail={campaignShell} />);
    expect(screen.getByText("No campaign-specific image hosts added.")).toBeInTheDocument();
    const add = screen.getByRole("button", { name: "Add host" });
    expect(add).toBeDisabled();
    const input = screen.getByLabelText("Add allowed image host");
    fireEvent.change(input, { target: { value: "  " } });
    expect(add).toBeDisabled();
    fireEvent.change(input, { target: { value: "CDN.Example.com" } });
    expect(add).toBeEnabled();
  });

  it("adds a normalized host immediately and clears the input after success", async () => {
    const detail = { ...campaignShell, imageAllowedHosts: ["existing.example"] };
    renderWithProviders(<ImagePolicySettings campaign="demo" detail={detail} />);
    expect(screen.getByRole("list", { name: "Campaign allowed image hosts" })).toBeInTheDocument();
    const input = screen.getByLabelText("Add allowed image host");
    fireEvent.change(input, { target: { value: " New.Example.com " } });
    fireEvent.click(screen.getByRole("button", { name: "Add host" }));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", {
        imageAllowedHosts: ["existing.example", "new.example.com"],
      }),
    );
    await waitFor(() => expect(input).toHaveValue(""));
  });

  it("removes a host immediately", async () => {
    const detail = {
      ...campaignShell,
      imageAllowedHosts: ["keep.example", "remove.example"],
    };
    renderWithProviders(<ImagePolicySettings campaign="demo" detail={detail} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove remove.example" }));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", {
        imageAllowedHosts: ["keep.example"],
      }),
    );
  });

  it("validates hosts locally and clears the error on typing", async () => {
    renderWithProviders(<ImagePolicySettings campaign="demo" detail={campaignShell} />);
    const input = screen.getByLabelText("Add allowed image host");
    fireEvent.change(input, { target: { value: "https://evil.example/x.png" } });
    fireEvent.click(screen.getByRole("button", { name: "Add host" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Enter a hostname/);
    expect(api.updateSettings).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "cdn.example.com" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("disables controls while a settings request is pending", async () => {
    let resolveSave: ((value: Awaited<ReturnType<typeof api.updateSettings>>) => void) | undefined;
    vi.mocked(api.updateSettings).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const detail = { ...campaignShell, imageAllowedHosts: ["existing.example"] };
    renderWithProviders(<ImagePolicySettings campaign="demo" detail={detail} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Automatic art" }));
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: "Allow images from any public host" }),
      ).toBeDisabled(),
    );
    expect(screen.getByRole("button", { name: "Add host" })).toBeDisabled();
    expect(screen.getByLabelText("Add allowed image host")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove existing.example" })).toBeDisabled();
    await act(async () => {
      resolveSave?.({ campaign: campaignDetail });
    });
    await waitFor(() => expect(screen.getByLabelText("Add allowed image host")).toBeEnabled());
  });

  it("shows Error and non-Error settings mutation failures", async () => {
    vi.mocked(api.updateSettings).mockRejectedValueOnce(new Error("Settings rejected."));
    const first = renderWithProviders(
      <ImagePolicySettings campaign="demo" detail={campaignShell} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Automatic art" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Settings rejected.");
    first.unmount();

    vi.mocked(api.updateSettings).mockRejectedValueOnce("offline");
    renderWithProviders(<ImagePolicySettings campaign="demo" detail={campaignShell} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Automatic art" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
  });
});

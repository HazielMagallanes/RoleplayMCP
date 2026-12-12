import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import "../src/i18n";
import { ConnectionSettings } from "../src/pages/settings/ConnectionSettings";
import { ThemeSidebar } from "../src/pages/settings/ThemeSidebar";
import * as api from "@/lib/api";
import { campaignDetail, campaignShell } from "./fixtures";
import { renderWithProviders } from "./helpers";

vi.mock("@/lib/api", () => ({
  createSession: vi.fn(),
  clearSession: vi.fn(),
  updateSettings: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.createSession).mockResolvedValue(undefined);
  vi.mocked(api.clearSession).mockResolvedValue(undefined);
  vi.mocked(api.updateSettings).mockResolvedValue({ campaign: campaignDetail });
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

describe("ThemeSidebar", () => {
  it("toggles automatic agent art", async () => {
    renderWithProviders(
      <ThemeSidebar campaign="demo" detail={campaignShell} theme={campaignShell.theme} />,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith("demo", { autoImagesEnabled: false }),
    );
  });
});

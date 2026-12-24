import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import "../../src/i18n";
import { TokenGate } from "@/components/TokenGate";
import * as api from "@/lib/api";
import { renderWithProviders } from "../helpers";

vi.mock("@/lib/api", () => ({
  createSession: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("TokenGate accessibility", () => {
  it("moves focus into the labelled token field on mount", () => {
    renderWithProviders(<TokenGate onUnlocked={vi.fn()} />);
    const input = screen.getByLabelText("Token");
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("type", "password");
    expect(input).toBeRequired();
    expect(screen.getByRole("heading", { level: 1, name: "Unlock the codex" })).toBeVisible();
  });

  it("announces an invalid token and returns the submit control to its normal state", async () => {
    vi.mocked(api.createSession).mockRejectedValue(new Error("Invalid token."));
    renderWithProviders(<TokenGate onUnlocked={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "wrong" } });
    const submit = screen.getByRole("button", { name: "Unlock" });
    fireEvent.click(submit);

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid token.");
    await waitFor(() => expect(submit).toBeEnabled());
    expect(submit).toHaveAccessibleName("Unlock");
    expect(screen.getByLabelText("Token")).toHaveValue("wrong");
  });

  it("does not submit an empty or whitespace-only token", async () => {
    renderWithProviders(<TokenGate onUnlocked={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(api.createSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ChatSessionCandidate } from "@roleplay/contracts";
import "../src/i18n";
import { ChatSessionPicker } from "../src/components/ChatSessionPicker";
import * as api from "@/lib/api";
import { renderWithProviders } from "./helpers";

vi.mock("@/lib/api", () => ({
  listChatSessions: vi.fn(),
}));

function candidate(overrides: Partial<ChatSessionCandidate> = {}): ChatSessionCandidate {
  return {
    id: "ses_free",
    title: "Harbor run",
    agent: "roleplay",
    model: { providerID: "provider", id: "model" },
    createdAt: 1_000,
    updatedAt: Date.UTC(2026, 0, 2),
    directory: "/campaigns/demo",
    running: false,
    linkedCampaign: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listChatSessions).mockResolvedValue({ sessions: [], nextCursor: null });
});

describe("ChatSessionPicker", () => {
  it("shows loading, error with retry and empty states", async () => {
    const pending = deferred<api.ChatSessionPage>();
    vi.mocked(api.listChatSessions).mockReturnValueOnce(pending.promise);
    const loadingView = renderWithProviders(
      <ChatSessionPicker
        campaign="demo"
        currentSessionId={null}
        busy={false}
        onChoose={vi.fn()}
        onStartNew={vi.fn()}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    pending.resolve({ sessions: [candidate()], nextCursor: null });
    expect(await screen.findByText("Harbor run")).toBeInTheDocument();
    loadingView.unmount();

    vi.mocked(api.listChatSessions)
      .mockRejectedValueOnce(new Error("Session list failed."))
      .mockResolvedValueOnce({ sessions: [candidate()], nextCursor: null });
    const errorView = renderWithProviders(
      <ChatSessionPicker
        campaign="demo"
        currentSessionId={null}
        busy={false}
        onChoose={vi.fn()}
        onStartNew={vi.fn()}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Session list failed.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Harbor run")).toBeInTheDocument();
    errorView.unmount();

    vi.mocked(api.listChatSessions).mockResolvedValueOnce({ sessions: [], nextCursor: null });
    renderWithProviders(
      <ChatSessionPicker
        campaign="demo"
        currentSessionId={null}
        busy={false}
        onChoose={vi.fn()}
        onStartNew={vi.fn()}
      />,
    );
    expect(await screen.findByText("No OpenCode sessions found")).toBeInTheDocument();
  });

  it("renders session details, disables linked rows and loads more pages", async () => {
    const onChoose = vi.fn();
    const onStartNew = vi.fn();
    const onCancel = vi.fn();
    const nextPage = deferred<api.ChatSessionPage>();
    vi.mocked(api.listChatSessions)
      .mockResolvedValueOnce({
        sessions: [
          candidate({
            id: "ses_current",
            title: "Current run",
            linkedCampaign: { slug: "demo", name: "Demo Crown" },
            running: true,
          }),
          candidate({
            id: "ses_other",
            title: null,
            agent: null,
            model: null,
            directory: null,
            updatedAt: Number.NaN,
            running: true,
            linkedCampaign: { slug: "other", name: "Other Crown" },
          }),
          candidate(),
        ],
        nextCursor: "cursor-2",
      })
      .mockReturnValueOnce(nextPage.promise);

    renderWithProviders(
      <ChatSessionPicker
        campaign="demo"
        currentSessionId="ses_current"
        busy={false}
        onChoose={onChoose}
        onStartNew={onStartNew}
        onCancel={onCancel}
      />,
    );

    const list = await screen.findByRole("list", { name: "Available OpenCode sessions" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText("Currently linked")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Running")).toBeInTheDocument();
    expect(within(rows[0]!).getByRole("button", { name: "Track Current run" })).toBeDisabled();

    expect(within(rows[1]!).getByText("Untitled session")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Linked to Other Crown")).toBeInTheDocument();
    expect(
      within(rows[1]!).getByText(/Agent: Unknown · Model: Unknown · Folder: Unknown/),
    ).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Updated —")).toBeInTheDocument();
    expect(within(rows[1]!).getByRole("button", { name: "Track Untitled session" })).toBeDisabled();

    const freeButton = within(rows[2]!).getByRole("button", { name: "Track Harbor run" });
    expect(freeButton).toBeEnabled();
    expect(
      within(rows[2]!).getByText(
        /Agent: roleplay · Model: provider\/model · Folder: \/campaigns\/demo/,
      ),
    ).toBeInTheDocument();
    fireEvent.click(freeButton);
    expect(onChoose).toHaveBeenCalledWith("ses_free");

    fireEvent.click(screen.getByRole("button", { name: "Start a new dedicated chat" }));
    expect(onStartNew).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    const loadMore = screen.getByRole("button", { name: "Load more" });
    fireEvent.click(loadMore);
    expect(api.listChatSessions).toHaveBeenLastCalledWith("demo", {
      limit: 20,
      cursor: "cursor-2",
    });
    expect(await screen.findByRole("button", { name: "Loading…" })).toBeDisabled();
    nextPage.resolve({
      sessions: [candidate({ id: "ses_page_2", title: "Second page" })],
      nextCursor: null,
    });
    expect(await screen.findByText("Second page")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("searches sessions with a debounced query and supports busy mode", async () => {
    vi.mocked(api.listChatSessions).mockImplementation(async (_campaign, params) => {
      if (params?.q) {
        return {
          sessions: [candidate({ id: "ses_search", title: "Harbor search" })],
          nextCursor: null,
        };
      }
      return { sessions: [candidate()], nextCursor: null };
    });
    const onChoose = vi.fn();
    const onStartNew = vi.fn();
    renderWithProviders(
      <ChatSessionPicker
        campaign="demo"
        currentSessionId={null}
        busy={true}
        onChoose={onChoose}
        onStartNew={onStartNew}
      />,
    );
    const firstButton = await screen.findByRole("button", { name: "Track Harbor run" });
    expect(firstButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "Start a new dedicated chat" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    fireEvent.click(firstButton);
    expect(onChoose).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Search OpenCode sessions"), {
      target: { value: "harbor" },
    });
    expect(await screen.findByText("Harbor search")).toBeInTheDocument();
    expect(api.listChatSessions).toHaveBeenLastCalledWith("demo", {
      limit: 20,
      q: "harbor",
    });
    fireEvent.change(screen.getByLabelText("Search OpenCode sessions"), {
      target: { value: "" },
    });
    await waitFor(() =>
      expect(api.listChatSessions).toHaveBeenLastCalledWith("demo", { limit: 20 }),
    );
  });
});

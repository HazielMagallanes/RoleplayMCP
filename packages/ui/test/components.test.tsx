import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import "../src/i18n";
import i18n from "../src/i18n";
import { ImageUpload } from "../src/components/ImageUpload";
import { ImageCredit } from "../src/components/ImageCredit";
import { IconTile } from "../src/components/IconTile";
import { LanguageMenu } from "../src/components/LanguageMenu";
import { RelationshipChip } from "../src/components/RelationshipChip";
import { EventCard } from "../src/components/cards/EventCard";
import { FactionCard } from "../src/components/cards/FactionCard";
import { ItemCard } from "../src/components/cards/ItemCard";
import { SkillCard } from "../src/components/cards/SkillCard";
import { Markdown } from "../src/components/Markdown";
import { Portrait } from "../src/components/Portrait";
import { EmptyState, ErrorState, PageLoading } from "../src/components/States";
import { TokenGate } from "../src/components/TokenGate";
import * as api from "@/lib/api";
import { event, factionSummary, item, skill } from "./fixtures";
import { renderWithProviders } from "./helpers";

vi.mock("@/lib/api", () => ({
  createSession: vi.fn(),
  uploadImage: vi.fn(),
  removeImage: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.createSession).mockResolvedValue(undefined);
  vi.mocked(api.uploadImage).mockResolvedValue({
    image: {
      id: "media-1",
      kind: "portrait",
      origin: "upload",
      width: 300,
      height: 400,
      variants: {},
      sourceUrl: null,
      sourcePage: null,
      credit: null,
    },
  });
  vi.mocked(api.removeImage).mockResolvedValue({ ok: true });
});

describe("TokenGate", () => {
  it("submits a token and unlocks", async () => {
    const onUnlocked = vi.fn();
    renderWithProviders(<TokenGate onUnlocked={onUnlocked} />);
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: " secret " } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(api.createSession).toHaveBeenCalledWith("secret"));
    expect(onUnlocked).toHaveBeenCalled();
  });

  it("shows the server error and stays locked", async () => {
    vi.mocked(api.createSession).mockRejectedValue(new Error("Invalid token."));
    const onUnlocked = vi.fn();
    renderWithProviders(<TokenGate onUnlocked={onUnlocked} />);
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid token.");
    expect(onUnlocked).not.toHaveBeenCalled();
  });

  it("uses the localized fallback for non-Error session failures", async () => {
    vi.mocked(api.createSession).mockRejectedValue("offline");
    renderWithProviders(<TokenGate onUnlocked={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That token was not accepted.");
  });
});

describe("ImageUpload", () => {
  it("uploads an image and invalidates queries", async () => {
    const onChanged = vi.fn();
    renderWithProviders(
      <ImageUpload
        campaign="demo"
        entityType="character"
        entity="character-1"
        hasImage={false}
        onChanged={onChanged}
      />,
    );
    const file = new File(["image"], "portrait.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Choose an image"), { target: { files: [file] } });
    await waitFor(() => expect(api.uploadImage).toHaveBeenCalled());
    expect(api.uploadImage).toHaveBeenCalledWith({
      campaign: "demo",
      entityType: "character",
      entity: "character-1",
      file,
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it("rejects wrong file types and oversized images before uploading", async () => {
    renderWithProviders(
      <ImageUpload campaign="demo" entityType="character" entity="character-1" hasImage={false} />,
    );
    const input = screen.getByLabelText("Choose an image");
    fireEvent.change(input, {
      target: { files: [new File(["text"], "note.txt", { type: "text/plain" })] },
    });
    expect(await screen.findByText("Choose an image file.")).toBeInTheDocument();
    const huge = new File(["x"], "huge.png", { type: "image/png" });
    Object.defineProperty(huge, "size", { value: 21 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [huge] } });
    expect(await screen.findByText("The image is larger than 20 MB.")).toBeInTheDocument();
    expect(api.uploadImage).not.toHaveBeenCalled();
  });

  it("surfaces upload failures and handles remove cancellation and errors", async () => {
    vi.mocked(api.uploadImage).mockRejectedValueOnce("offline");
    vi.mocked(api.removeImage).mockRejectedValueOnce(new Error("Remove failed."));
    renderWithProviders(
      <ImageUpload campaign="demo" entityType="character" entity="character-1" hasImage />,
    );
    fireEvent.change(screen.getByLabelText("Choose an image"), {
      target: { files: [new File(["image"], "portrait.png", { type: "image/png" })] },
    });
    expect(await screen.findByText("The image could not be uploaded.")).toBeInTheDocument();

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    expect(api.removeImage).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    expect(await screen.findByText("Remove failed.")).toBeInTheDocument();
  });

  it("removes an existing image after confirmation", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithProviders(
      <ImageUpload campaign="demo" entityType="faction" entity="faction-1" hasImage />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    await waitFor(() =>
      expect(api.removeImage).toHaveBeenCalledWith({
        campaign: "demo",
        entityType: "faction",
        entity: "faction-1",
      }),
    );
  });

  it("ignores empty file selections and triggers the hidden input from the button", () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
    renderWithProviders(
      <ImageUpload campaign="demo" entityType="character" entity="character-1" hasImage={false} />,
    );
    const input = screen.getByLabelText("Choose an image");
    fireEvent.change(input, { target: { files: [] } });
    expect(api.uploadImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Upload portrait" }));
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it("surfaces Error uploads, non-Error removals and clears files when unmounted", async () => {
    vi.mocked(api.uploadImage).mockRejectedValueOnce(new Error("Upload failed."));
    const view = renderWithProviders(
      <ImageUpload campaign="demo" entityType="faction" entity="faction-1" hasImage compact />,
    );
    const input = screen.getByLabelText("Choose an image");
    fireEvent.change(input, {
      target: { files: [new File(["image"], "portrait.png", { type: "image/png" })] },
    });
    expect(await screen.findByText("Upload failed.")).toBeInTheDocument();
    view.unmount();

    vi.mocked(api.removeImage).mockRejectedValueOnce("offline");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const removeView = renderWithProviders(
      <ImageUpload campaign="demo" entityType="faction" entity="faction-1" hasImage />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    expect(await screen.findByText("The image could not be uploaded.")).toBeInTheDocument();
    removeView.unmount();

    let resolveUpload: ((value: Awaited<ReturnType<typeof api.uploadImage>>) => void) | undefined;
    vi.mocked(api.uploadImage).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve;
        }),
    );
    const pending = renderWithProviders(
      <ImageUpload campaign="demo" entityType="character" entity="character-1" hasImage={false} />,
    );
    fireEvent.change(screen.getByLabelText("Choose an image"), {
      target: { files: [new File(["image"], "portrait.png", { type: "image/png" })] },
    });
    pending.unmount();
    resolveUpload?.({
      image: {
        id: "media-1",
        kind: "portrait",
        origin: "upload",
        width: 1,
        height: 1,
        variants: {},
        sourceUrl: null,
        sourcePage: null,
        credit: null,
      },
    });
    await Promise.resolve();
  });
});

describe("Markdown", () => {
  it("opens links safely and ignores remote images", () => {
    const { container } = renderWithProviders(
      <Markdown>{`[source](https://example.com)\n\n![tracker](https://example.com/pixel.png)`}</Markdown>,
    );
    const link = screen.getByRole("link", { name: "source" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("Portrait", () => {
  it("uses unique gradient ids for placeholders", () => {
    const { container } = renderWithProviders(
      <>
        <Portrait name="Kael" imageUrl={null} placeholder="pc_question" alt="Kael portrait" />
        <Portrait name="Kael" imageUrl={null} placeholder="pc_question" alt="Second Kael" />
      </>,
    );
    const ids = [...container.querySelectorAll("linearGradient")].map((node) => node.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe("States", () => {
  it("renders loading, empty and retryable error states", () => {
    const onRetry = vi.fn();
    renderWithProviders(
      <>
        <PageLoading />
        <EmptyState title="Nothing here" body="Try another filter." />
        <ErrorState error={new Error("Boom")} onRetry={onRetry} />
      </>,
    );
    expect(screen.getByRole("status", { name: "Loading…" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByText("Try another filter.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Boom");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("component edge branches", () => {
  it("renders a generic error for non-Error values and hides null relationship chips", () => {
    renderWithProviders(
      <>
        <ErrorState error="plain failure" />
        <RelationshipChip relationship={null} />
      </>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
  });

  it("handles missing attribution fields and both credit/link combinations", () => {
    const empty = renderWithProviders(
      <ImageCredit
        attribution={{ origin: "upload", sourceUrl: null, sourcePage: null, credit: null }}
      />,
    );
    expect(empty.container).toBeEmptyDOMElement();
    empty.unmount();

    const pageOnly = renderWithProviders(
      <ImageCredit
        attribution={{
          origin: "agent_search",
          sourceUrl: null,
          sourcePage: "https://example.com/page",
          credit: null,
        }}
      />,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "https://example.com/page");
    pageOnly.unmount();

    renderWithProviders(
      <ImageCredit
        attribution={{ origin: "generated", sourceUrl: null, sourcePage: null, credit: "Studio" }}
      />,
    );
    expect(screen.getByText("Studio")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("falls back from broken and missing icon tile images", () => {
    const { rerender } = renderWithProviders(
      <IconTile icon="🗡" imageUrl="/media/icon/card" alt="Sword" />,
    );
    const image = screen.getByRole("img", { name: "Sword" });
    fireEvent.error(image);
    expect(screen.getByText("🗡")).toBeInTheDocument();
    rerender(<IconTile icon="🛡" imageUrl={null} alt="Shield" />);
    expect(screen.getByText("🛡")).toBeInTheDocument();
  });

  it("switches languages through the language menu", async () => {
    await i18n.changeLanguage("fr");
    renderWithProviders(<LanguageMenu />);
    const select = screen.getByLabelText("Language");
    expect(select).toHaveValue("en");
    fireEvent.change(select, { target: { value: "es" } });
    await waitFor(() => expect(localStorage.getItem("roleplay.lang")).toBe("es"));
    await i18n.changeLanguage("en");
  });

  it("handles broken portraits and all placeholder variants", () => {
    const { rerender } = renderWithProviders(
      <Portrait name="Kael" imageUrl="/media/p/card" placeholder="none" alt="Broken portrait" />,
    );
    fireEvent.error(screen.getByRole("img", { name: "Broken portrait" }));
    expect(screen.getByRole("img", { name: "Broken portrait" })).toHaveTextContent("?");
    rerender(<Portrait name="Mira Voss" imageUrl={null} placeholder="npc_mystery" alt="Mira" />);
    expect(screen.getByText("Mira")).toBeInTheDocument();
    rerender(<Portrait name="Kael" imageUrl={null} placeholder="none" alt="Kael" />);
    expect(screen.getByRole("img", { name: "Kael" })).toHaveTextContent("?");
  });

  it("renders card variants for empty holders, attribute flags, images and undated events", () => {
    const emptyHolders = renderWithProviders(
      <ItemCard item={{ ...item, holders: [] }} campaign="demo" />,
    );
    expect(screen.getAllByText(/Unheld/).length).toBeGreaterThan(0);
    emptyHolders.unmount();

    renderWithProviders(
      <>
        <ItemCard
          item={{
            ...item,
            holders: [
              { characterId: "c1", characterName: "Solo", quantity: 1, equipped: true },
              { characterId: "c2", characterName: "Pair", quantity: 2, equipped: false },
            ],
          }}
          campaign="demo"
        />
        <SkillCard skill={{ ...skill, holders: [] }} campaign="demo" />
        <FactionCard
          faction={{
            ...factionSummary,
            imageUrl: "/media/emblem/card",
            standing: 15,
          }}
          campaign="demo"
        />
        <EventCard
          event={{
            ...event,
            worldYear: null,
            worldDateLabel: null,
            worldTimeOfDay: null,
            details: "A longer report.",
            factions: [{ id: factionSummary.id, name: factionSummary.name }],
          }}
        />
      </>,
    );
    expect(screen.getByText(/Solo/)).toBeInTheDocument();
    expect(screen.getByText(/Pair ×2/)).toBeInTheDocument();
    expect(screen.getAllByText(/Equipped/).length).toBeGreaterThan(0);
    expect(screen.getByText("No one has trained this yet.")).toBeInTheDocument();
    const emblem = screen.getByRole("img", { name: /Harbor Guild/ });
    expect(emblem).toBeInTheDocument();
    fireEvent.error(emblem);
    expect(screen.getByRole("heading", { name: "Harbor Guild" })).toBeInTheDocument();
    expect(screen.getByText(/\+15/)).toBeInTheDocument();
    expect(screen.getByText("A longer report.")).toBeInTheDocument();
    expect(screen.getAllByText("Harbor Guild").length).toBeGreaterThan(0);
  });
});

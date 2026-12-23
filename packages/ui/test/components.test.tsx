import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import "../src/i18n";
import { ImageUpload } from "../src/components/ImageUpload";
import { Markdown } from "../src/components/Markdown";
import { Portrait } from "../src/components/Portrait";
import { EmptyState, ErrorState, PageLoading } from "../src/components/States";
import { TokenGate } from "../src/components/TokenGate";
import * as api from "@/lib/api";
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

import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { createEvent, fireEvent, screen } from "@testing-library/react";
import "../src/i18n";
import { DetailsDialog } from "../src/components/DetailsDialog";
import { renderWithProviders } from "./helpers";

function DialogHarness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      {open && (
        <DetailsDialog
          title="Guild token"
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        >
          <p>Full details</p>
          <a href="#first">First action</a>
          <button type="button">Last action</button>
        </DetailsDialog>
      )}
    </>
  );
}

function openDialog() {
  const trigger = screen.getByRole("button", { name: "Open dialog" });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Guild token" });
  return { trigger, dialog };
}

function pressKey(element: Element, init: KeyboardEventInit): boolean {
  const event = createEvent.keyDown(element, init);
  fireEvent(element, event);
  return event.defaultPrevented;
}

describe("DetailsDialog", () => {
  it("closes from the close button, Escape and backdrop while restoring focus", () => {
    const onClose = vi.fn();
    renderWithProviders(<DialogHarness onClose={onClose} />);

    const { trigger, dialog } = openDialog();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const heading = screen.getByRole("heading", { name: "Guild token" });
    expect(dialog).toHaveAttribute("aria-labelledby", heading.id);
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();

    fireEvent.keyDown(document, { key: "Enter" });
    fireEvent.mouseDown(dialog);
    expect(screen.getByRole("dialog", { name: "Guild token" })).toBeInTheDocument();

    fireEvent.mouseDown(dialog.parentElement!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onClose).toHaveBeenCalledTimes(1);

    openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onClose).toHaveBeenCalledTimes(2);

    openDialog();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("traps Tab focus inside the dialog", () => {
    renderWithProviders(<DialogHarness />);
    const { dialog } = openDialog();
    const close = screen.getByRole("button", { name: "Close" });
    const link = screen.getByRole("link", { name: "First action" });
    const last = screen.getByRole("button", { name: "Last action" });
    expect(dialog).toBeInTheDocument();
    expect(close).toHaveFocus();

    expect(pressKey(close, { key: "Tab" })).toBe(false);
    expect(close).toHaveFocus();

    last.focus();
    expect(pressKey(last, { key: "Tab" })).toBe(true);
    expect(close).toHaveFocus();

    expect(pressKey(close, { key: "Tab", shiftKey: true })).toBe(true);
    expect(last).toHaveFocus();

    link.focus();
    expect(pressKey(link, { key: "Tab" })).toBe(false);
    expect(link).toHaveFocus();

    expect(pressKey(link, { key: "Tab", shiftKey: true })).toBe(false);
    expect(link).toHaveFocus();
  });
});

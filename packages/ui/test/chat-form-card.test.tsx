import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ChatForm } from "@roleplay/contracts";
import "../src/i18n";
import { ChatFormCard } from "../src/components/ChatFormCard";

const questionForm: ChatForm = {
  id: "frm_1",
  title: "Questions",
  description: "Answer all",
  fields: [
    { key: "hidden", type: "string", hidden: true, title: "Hidden" },
    {
      key: "flag",
      type: "boolean",
      title: "Ready?",
      default: true,
      description: "Check when ready",
    },
    { key: "flag2", type: "boolean", default: false },
    {
      key: "tags",
      type: "multiselect",
      title: "Pick tags",
      description: "Multiple allowed",
      default: ["a"],
      options: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ],
    },
    {
      key: "choice",
      type: "string",
      title: "Choice",
      required: true,
      description: "Pick one",
      options: [
        { value: "x", label: "X" },
        { value: "y", label: "Y" },
      ],
    },
    {
      key: "custom",
      type: "string",
      title: "Custom",
      custom: true,
      options: [{ value: "z", label: "Z" }],
      placeholder: "Type here",
    },
    {
      key: "external",
      type: "external",
      title: "Link",
      options: [{ value: "e", label: "E" }],
    },
    { key: "level", type: "number", title: "Level", default: 2 },
    { key: "count", type: "integer", title: "Count" },
    { key: "email", type: "string", title: "Email", format: "email" },
    { key: "uri", type: "string", title: "URI", format: "uri" },
    { key: "date", type: "string", title: "Date", format: "date" },
    { key: "when", type: "string", title: "When", format: "date-time" },
    { key: "plain", type: "string" },
  ],
};

describe("ChatFormCard", () => {
  it("renders every field type, keeps hidden fields out and submits answers", () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    render(
      <ChatFormCard form={questionForm} busy={false} onSubmit={onSubmit} onCancel={onCancel} />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Questions" })).toBeInTheDocument();
    expect(screen.getByText("Answer all")).toBeInTheDocument();
    expect(screen.queryByLabelText("Hidden")).not.toBeInTheDocument();

    const flag = screen.getByLabelText("Ready?");
    expect(flag).toBeChecked();
    expect(flag).toHaveAccessibleDescription("Check when ready");
    fireEvent.click(flag);
    expect(flag).not.toBeChecked();

    const flag2 = screen.getByLabelText("flag2");
    expect(flag2).not.toBeChecked();
    fireEvent.click(flag2);
    expect(flag2).toBeChecked();

    const tagA = screen.getByLabelText("A");
    const tagB = screen.getByLabelText("B");
    expect(tagA).toBeChecked();
    fireEvent.click(tagA);
    fireEvent.click(tagB);
    expect(tagA).not.toBeChecked();
    expect(tagB).toBeChecked();

    const choice = screen.getByLabelText("Choice");
    expect(choice).toBeRequired();
    expect(choice).toHaveAccessibleDescription("Pick one");
    expect(choice).toHaveValue("");
    fireEvent.change(choice, { target: { value: "y" } });
    expect(choice).toHaveValue("y");

    const custom = screen.getByLabelText("Custom");
    expect(custom).toHaveAttribute("type", "text");
    expect(custom).toHaveAttribute("placeholder", "Type here");
    fireEvent.change(custom, { target: { value: "hello" } });

    const external = screen.getByLabelText("Link");
    expect(external).toHaveAttribute("type", "text");
    fireEvent.change(external, { target: { value: "https://example.com" } });

    const level = screen.getByLabelText("Level");
    expect(level).toHaveAttribute("type", "number");
    expect(level).toHaveValue(2);
    fireEvent.change(level, { target: { value: "3.5" } });

    fireEvent.change(screen.getByLabelText("Count"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.com" } });
    fireEvent.change(screen.getByLabelText("URI"), { target: { value: "https://example.com" } });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-01-02" } });
    fireEvent.change(screen.getByLabelText("When"), { target: { value: "2026-01-02T03:04" } });
    fireEvent.change(screen.getByLabelText("plain"), { target: { value: "note" } });

    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("URI")).toHaveAttribute("type", "url");
    expect(screen.getByLabelText("Date")).toHaveAttribute("type", "date");
    expect(screen.getByLabelText("When")).toHaveAttribute("type", "datetime-local");

    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmit).toHaveBeenCalledWith({
      flag: false,
      flag2: true,
      tags: ["b"],
      choice: "y",
      custom: "hello",
      external: "https://example.com",
      level: 3.5,
      count: 7,
      email: "a@example.com",
      uri: "https://example.com",
      date: "2026-01-02",
      when: "2026-01-02T03:04",
      plain: "note",
    });

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("handles minimal forms, extra rerendered fields and busy controls", () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const minimal: ChatForm = {
      id: "frm_2",
      title: "Minimal",
      fields: [{ key: "note", type: "string" }],
    };
    const view = render(
      <ChatFormCard form={minimal} busy={true} onSubmit={onSubmit} onCancel={onCancel} />,
    );
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeDisabled();
    expect(screen.getByLabelText("note")).not.toHaveAttribute("aria-describedby");
    fireEvent.change(screen.getByLabelText("note"), { target: { value: " " } });

    view.rerender(
      <ChatFormCard
        form={{
          ...minimal,
          fields: [
            ...minimal.fields,
            { key: "lateTags", type: "multiselect" },
            { key: "lateCheck", type: "boolean" },
            { key: "lateText", type: "string" },
          ],
        }}
        busy={false}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />,
    );
    expect(screen.queryByRole("checkbox")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(onSubmit).toHaveBeenCalledWith({
      note: "",
      lateTags: [],
      lateCheck: true,
      lateText: "",
    });
  });
});

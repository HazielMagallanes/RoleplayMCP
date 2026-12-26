import { describe, expect, it } from "vitest";
import { buildChatFormAnswer, initialChatFormValues } from "../src/lib/chat-form";

describe("chat form values", () => {
  it("initializes defaults for each field type", () => {
    expect(
      initialChatFormValues([
        { key: "flag", type: "boolean", default: true },
        { key: "otherFlag", type: "boolean" },
        { key: "tags", type: "multiselect", default: ["a", "b"] },
        { key: "noTags", type: "multiselect" },
        { key: "name", type: "string", default: "Mira" },
        { key: "level", type: "number", default: 4 },
        { key: "empty", type: "string" },
      ]),
    ).toEqual({
      flag: true,
      otherFlag: false,
      tags: ["a", "b"],
      noTags: [],
      name: "Mira",
      level: "4",
      empty: "",
    });
  });

  it("builds answers while skipping hidden fields and invalid numbers", () => {
    const fields = [
      { key: "flag", type: "boolean" as const },
      { key: "tags", type: "multiselect" as const },
      { key: "name", type: "string" as const },
      { key: "level", type: "number" as const },
      { key: "count", type: "integer" as const },
      { key: "bad", type: "number" as const },
      { key: "missingNumber", type: "number" as const },
      { key: "hidden", type: "string" as const, hidden: true },
    ];
    expect(
      buildChatFormAnswer(fields, {
        flag: "not-a-boolean",
        tags: ["a"],
        name: "  Mira  ",
        level: "4.5",
        count: "3",
        bad: "not-a-number",
      }),
    ).toEqual({
      flag: false,
      tags: ["a"],
      name: "Mira",
      level: 4.5,
      count: 3,
    });
    expect(
      buildChatFormAnswer(fields, {
        flag: true,
        tags: "not-an-array",
        name: 7,
        level: "",
        count: "  ",
        bad: "Infinity",
        missingNumber: "2",
        hidden: "secret",
      } as never),
    ).toEqual({
      flag: true,
      tags: [],
      name: "",
      missingNumber: 2,
    });
  });
});

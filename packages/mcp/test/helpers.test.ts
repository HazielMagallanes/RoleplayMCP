import { describe, expect, it } from "vitest";
import { AppError, createLogger } from "@roleplay/core";
import { ZodError } from "zod";
import { fail, guarded, ok } from "../src/tools/helpers.js";

const logger = createLogger("silent", 2);

describe("MCP tool helpers", () => {
  it("wraps success and explicit failure results", () => {
    expect(ok("saved", { value: 1 })).toEqual({
      content: [{ type: "text", text: "saved" }],
      structuredContent: { value: 1 },
    });
    const failed = fail("nope");
    expect(failed).toMatchObject({ isError: true, content: [{ type: "text", text: "nope" }] });
  });

  it("logs and wraps the success or explicit error result", async () => {
    await expect(guarded(logger, "ok_tool", async () => ok("done", {}))).resolves.toMatchObject({
      content: [{ type: "text", text: "done" }],
    });
    await expect(guarded(logger, "fail_tool", async () => fail("bad"))).resolves.toMatchObject({
      isError: true,
    });
  });

  it("maps database busy, application, Zod and unexpected errors to safe tool errors", async () => {
    const busy = await guarded(logger, "db_busy", async () => {
      throw Object.assign(new Error("lock timeout"), { code: "55P03" });
    });
    expect(busy).toMatchObject({
      isError: true,
      content: [{ type: "text", text: "The database is busy; retry shortly." }],
    });

    const withCandidates = await guarded(logger, "ambiguous", async () => {
      throw new AppError("AMBIGUOUS", 'More than one character matches "K".', {
        candidates: [
          { id: "id-1", name: "Kael" },
          { id: "id-2", name: "Kira" },
        ],
      });
    });
    expect(withCandidates.content).toEqual([
      {
        type: "text",
        text: 'More than one character matches "K".\nCandidates: Kael (id-1), Kira (id-2)',
      },
    ]);

    const plainAppError = await guarded(logger, "missing", async () => {
      throw new AppError("NOT_FOUND", "Character missing was not found.");
    });
    expect(plainAppError.content).toEqual([
      { type: "text", text: "Character missing was not found." },
    ]);

    const validation = await guarded(logger, "validation", async () => {
      throw new ZodError([{ code: "custom", path: ["name"], message: "required" }]);
    });
    expect(validation.content).toEqual([{ type: "text", text: "Invalid input: name: required" }]);

    const rootValidation = await guarded(logger, "root_validation", async () => {
      throw new ZodError([{ code: "custom", path: [], message: "invalid root" }]);
    });
    expect(rootValidation.content).toEqual([
      { type: "text", text: "Invalid input: value: invalid root" },
    ]);

    const unexpected = await guarded(logger, "unexpected", async () => {
      throw new Error("secret internal detail");
    });
    expect(unexpected.content).toEqual([
      { type: "text", text: "The tool failed unexpectedly. Check the server logs for details." },
    ]);
  });
});

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Logger } from "@roleplay/core";
import { AppError, isDatabaseBusy } from "@roleplay/core";
import { ZodError } from "zod";

export function ok(text: string, data: unknown): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: data as Record<string, unknown>,
  };
}

export function fail(text: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text }],
  };
}

export async function guarded(
  logger: Logger,
  tool: string,
  callback: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  const startedAt = Date.now();
  try {
    const result = await callback();
    logger.info({ tool, durationMs: Date.now() - startedAt, ok: !result.isError }, "mcp tool");
    return result;
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    if (isDatabaseBusy(error)) {
      logger.warn({ tool, durationMs }, "mcp tool database busy");
      return fail("The database is busy; retry shortly.");
    }
    if (error instanceof AppError) {
      logger.warn(
        { tool, durationMs, code: error.code, status: error.status },
        "mcp tool rejected",
      );
      const candidates = error.candidates?.length
        ? `\nCandidates: ${error.candidates.map((candidate) => `${candidate.name} (${candidate.id})`).join(", ")}`
        : "";
      return fail(`${error.message}${candidates}`);
    }
    if (error instanceof ZodError) {
      logger.warn({ tool, durationMs, issues: error.issues.length }, "mcp tool validation failed");
      return fail(
        `Invalid input: ${error.issues
          .map((issue) => `${issue.path.join(".") || "value"}: ${issue.message}`)
          .join("; ")}`,
      );
    }
    logger.error({ tool, durationMs, err: error }, "mcp tool failed");
    return fail("The tool failed unexpectedly. Check the server logs for details.");
  }
}

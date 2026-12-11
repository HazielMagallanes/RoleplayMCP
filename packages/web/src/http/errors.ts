import { z } from "zod";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    candidates: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  }),
});

export type AppContext = Context;

export function json(schema: z.ZodType, description = "OK") {
  return {
    description,
    content: {
      "application/json": { schema },
    },
  };
}

export function errorJson(description: string) {
  return {
    description,
    content: {
      "application/json": { schema: errorSchema },
    },
  };
}

export function validationMessage(error: z.ZodError): string {
  return (
    error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
      .join("; ") || "Invalid request."
  );
}

export function apiError(
  c: AppContext,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
) {
  const requestId: unknown = c.get("requestId");
  return c.json(
    {
      error: {
        code,
        message,
        requestId: typeof requestId === "string" ? requestId : undefined,
        ...extra,
      },
    },
    status,
  );
}

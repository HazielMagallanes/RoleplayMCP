import pino, { type Logger } from "pino";

export type { Logger };

function stripSql(value: string | undefined): string | undefined {
  if (!value) return value;
  return value
    .replace(/\nparams:[\s\S]*$/i, "")
    .replace(/^Failed query:[\s\S]*/i, "Database query failed");
}

function databaseCode(error: Error): string | undefined {
  const cause = error.cause;
  if (!cause || typeof cause !== "object") return undefined;
  const code = (cause as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/**
 * Pino's error serializer happens after redaction paths are applied. Drizzle
 * embeds SQL and bound parameters in `error.message`/`error.stack`, so those
 * fields must be sanitized explicitly; otherwise campaign prose can reach logs
 * on a failed insert or update.
 */
export function serializeError(value: unknown): unknown {
  if (!(value instanceof Error)) return value;
  const isDatabaseError =
    value.name === "DrizzleQueryError" || /^Failed query:/.test(value.message);
  if (isDatabaseError) {
    const code = databaseCode(value);
    return {
      type: value.name,
      message: "Database query failed",
      ...(code ? { code } : {}),
    };
  }
  return {
    type: value.name,
    message: stripSql(value.message),
    ...(value.stack ? { stack: stripSql(value.stack) } : {}),
  };
}

export function createLogger(level = "info", destination: 1 | 2 = 2): Logger {
  return pino(
    {
      level,
      serializers: { err: serializeError },
      redact: {
        paths: [
          "DATABASE_URL",
          "databaseUrl",
          "token",
          "apiToken",
          "headers.authorization",
          "query",
          "params",
          "err.query",
          "err.params",
          "err.cause.query",
          "err.cause.params",
        ],
        censor: "[redacted]",
      },
    },
    pino.destination(destination),
  );
}

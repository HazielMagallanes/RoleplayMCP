export type ErrorCode =
  "BAD_REQUEST" | "NOT_FOUND" | "AMBIGUOUS" | "CONFLICT" | "FORBIDDEN" | "INTERNAL";

export interface Candidate {
  id: string;
  name: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly candidates?: Candidate[];

  constructor(
    code: ErrorCode,
    message: string,
    options: { status?: number; details?: unknown; candidates?: Candidate[]; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.status = options.status ?? statusForCode(code);
    this.details = options.details;
    this.candidates = options.candidates;
  }
}

function statusForCode(code: ErrorCode): number {
  switch (code) {
    case "BAD_REQUEST":
      return 400;
    case "NOT_FOUND":
      return 404;
    case "AMBIGUOUS":
      return 409;
    case "CONFLICT":
      return 409;
    case "FORBIDDEN":
      return 403;
    case "INTERNAL":
      return 500;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function notFound(entity: string, ref: string): AppError {
  return new AppError("NOT_FOUND", `${entity} "${ref}" was not found.`);
}

export function ambiguous(entity: string, ref: string, candidates: Candidate[]): AppError {
  const list = candidates.map((candidate) => `${candidate.name} (${candidate.id})`).join(", ");
  return new AppError("AMBIGUOUS", `More than one ${entity} matches "${ref}": ${list}.`, {
    candidates,
  });
}

export function badRequest(message: string, details?: unknown): AppError {
  return new AppError("BAD_REQUEST", message, { details });
}

export function conflict(message: string, details?: unknown): AppError {
  return new AppError("CONFLICT", message, { details });
}

export function assertFound<T>(value: T | undefined, entity: string, ref: string): T {
  if (value === undefined) throw notFound(entity, ref);
  return value;
}

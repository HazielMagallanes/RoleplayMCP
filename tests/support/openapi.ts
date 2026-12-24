import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";

export interface OpenApiOperation {
  security?: unknown[];
  responses?: Record<string, OpenApiResponse>;
}

export interface OpenApiResponse {
  description?: string;
  content?: Record<string, { schema?: Record<string, unknown> }>;
}

export interface OpenApiDocument {
  openapi: string;
  security?: unknown[];
  paths: Record<string, Record<string, OpenApiOperation>>;
}

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete"]);

export function apiOperations(spec: OpenApiDocument) {
  const operations: {
    method: string;
    path: string;
    operation: OpenApiOperation;
  }[] = [];
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      if (HTTP_METHODS.has(method)) operations.push({ method, path, operation });
    }
  }
  return operations;
}

export function responseSchema(
  spec: OpenApiDocument,
  method: string,
  path: string,
  status: number,
): Record<string, unknown> | undefined {
  const operation = spec.paths[path]?.[method.toLowerCase()];
  const response = operation?.responses?.[String(status)] ?? operation?.responses?.default;
  return response?.content?.["application/json"]?.schema;
}

export function createResponseValidator(spec: OpenApiDocument) {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  const cache = new Map<string, ValidateFunction>();

  return function assertResponse(
    method: string,
    path: string,
    status: number,
    body: unknown,
  ): void {
    const schema = responseSchema(spec, method, path, status);
    if (!schema) {
      throw new Error(`OpenAPI does not document a JSON schema for ${method} ${path} ${status}`);
    }
    const key = `${method} ${path} ${status}`;
    let validate = cache.get(key);
    if (!validate) {
      validate = ajv.compile(schema);
      cache.set(key, validate);
    }
    if (!validate(body)) {
      const details = ajv.errorsText(validate.errors, { separator: "; " });
      throw new Error(`${method} ${path} ${status} does not match OpenAPI: ${details}`);
    }
  };
}

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { createLogger } from "../../packages/core/src/index.js";
import { createWebApp } from "../../packages/web/src/app.js";

type Json = Record<string, unknown>;

interface Operation {
  parameters?: Json[];
  requestBody?: { required?: boolean; content?: Record<string, { schema?: Json }> };
  responses?: Record<string, { content?: Record<string, { schema?: Json }> }>;
}

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const baselinePath = join(repoRoot, "docs", "openapi.json");

async function generateSpec(): Promise<Json> {
  const { app } = createWebApp({
    db: {} as never,
    config: {
      databaseUrl: "postgres://invalid/invalid",
      mediaDir: join(repoRoot, "data", "media"),
      importDir: join(repoRoot, "data", "imports"),
      webHost: "127.0.0.1",
      webPort: 4317,
      logLevel: "silent",
    },
    mediaStore: {} as never,
    logger: createLogger("silent", 1),
  });
  const response = await app.request("/api/openapi.json", {
    headers: { host: "127.0.0.1:4317" },
  });
  if (!response.ok) throw new Error(`OpenAPI endpoint returned ${response.status}`);
  return (await response.json()) as Json;
}

function asObject(value: unknown): Json | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

function compareSchema(
  base: Json | undefined,
  current: Json | undefined,
  path: string,
  direction: "request" | "response",
  issues: string[],
): void {
  if (!base || !current) {
    if (base && !current) issues.push(`${path}: schema removed`);
    return;
  }
  if (base.$ref !== current.$ref && !isDeepStrictEqual(base.$ref, current.$ref)) {
    issues.push(`${path}: schema reference changed`);
    return;
  }
  const baseType = base.type;
  const currentType = current.type;
  if (!isDeepStrictEqual(baseType, currentType)) {
    issues.push(
      `${path}: type changed from ${JSON.stringify(baseType)} to ${JSON.stringify(currentType)}`,
    );
  }

  const baseEnum = base.enum;
  const currentEnum = current.enum;
  if (Array.isArray(baseEnum)) {
    if (!Array.isArray(currentEnum)) {
      issues.push(`${path}: enum constraint removed from ${direction}`);
    } else {
      for (const value of baseEnum) {
        if (!currentEnum.some((candidate) => isDeepStrictEqual(candidate, value))) {
          issues.push(`${path}: enum value ${JSON.stringify(value)} removed`);
        }
      }
    }
  }

  const baseProperties = asObject(base.properties);
  const currentProperties = asObject(current.properties);
  if (baseProperties) {
    for (const [key, baseProperty] of Object.entries(baseProperties)) {
      const currentProperty = asObject(currentProperties?.[key]);
      if (!currentProperty) {
        issues.push(`${path}.properties.${key}: property removed`);
      } else {
        compareSchema(
          asObject(baseProperty),
          currentProperty,
          `${path}.properties.${key}`,
          direction,
          issues,
        );
      }
    }
  }
  const baseRequired = Array.isArray(base.required) ? base.required : [];
  const currentRequired = Array.isArray(current.required) ? current.required : [];
  if (direction === "request") {
    for (const field of currentRequired) {
      if (!baseRequired.includes(field)) {
        issues.push(`${path}: request field "${String(field)}" became required`);
      }
    }
  } else {
    for (const field of baseRequired) {
      if (!currentRequired.includes(field)) {
        issues.push(`${path}: response field "${String(field)}" is no longer guaranteed`);
      }
    }
  }

  const baseItems = asObject(base.items);
  const currentItems = asObject(current.items);
  if (baseItems && currentItems) {
    compareSchema(baseItems, currentItems, `${path}[]`, direction, issues);
  }
}

function compareOperation(
  base: Operation,
  current: Operation,
  path: string,
  issues: string[],
): void {
  const baseParameters = base.parameters ?? [];
  const currentParameters = current.parameters ?? [];
  for (const parameter of baseParameters) {
    const name = String(parameter.name);
    const location = String(parameter.in);
    const match = currentParameters.find(
      (candidate) => candidate.name === name && candidate.in === location,
    );
    if (!match) {
      issues.push(`${path}: parameter "${name}" in ${location} removed`);
    } else if (parameter.required !== true && match.required === true) {
      issues.push(`${path}: parameter "${name}" became required`);
    }
  }

  if (base.requestBody) {
    if (!current.requestBody) {
      issues.push(`${path}: request body removed`);
    } else {
      if (base.requestBody.required !== true && current.requestBody.required === true) {
        issues.push(`${path}: request body became required`);
      }
      for (const [mediaType, baseMedia] of Object.entries(base.requestBody.content ?? {})) {
        const currentMedia = current.requestBody.content?.[mediaType];
        if (!currentMedia) {
          issues.push(`${path}: request content type ${mediaType} removed`);
        } else {
          compareSchema(
            baseMedia.schema,
            currentMedia.schema,
            `${path} request ${mediaType}`,
            "request",
            issues,
          );
        }
      }
    }
  }

  for (const [status, baseResponse] of Object.entries(base.responses ?? {})) {
    const currentResponse = current.responses?.[status];
    if (!currentResponse) {
      issues.push(`${path}: response status ${status} removed`);
      continue;
    }
    for (const [mediaType, baseMedia] of Object.entries(baseResponse.content ?? {})) {
      const currentMedia = currentResponse.content?.[mediaType];
      if (!currentMedia) {
        issues.push(`${path}: response ${status} content type ${mediaType} removed`);
      } else {
        compareSchema(
          baseMedia.schema,
          currentMedia.schema,
          `${path} ${status} ${mediaType}`,
          "response",
          issues,
        );
      }
    }
  }
}

function breakingChanges(base: Json, current: Json): string[] {
  const issues: string[] = [];
  const basePaths = asObject(base.paths) ?? {};
  const currentPaths = asObject(current.paths) ?? {};
  for (const [route, basePath] of Object.entries(basePaths)) {
    const currentPath = asObject(currentPaths[route]);
    if (!currentPath) {
      issues.push(`${route}: path removed`);
      continue;
    }
    for (const method of HTTP_METHODS) {
      const baseOperation = asObject(asObject(basePath)?.[method]) as Operation | undefined;
      if (!baseOperation) continue;
      const currentOperation = asObject(currentPath[method]) as Operation | undefined;
      if (!currentOperation) {
        issues.push(`${method.toUpperCase()} ${route}: operation removed`);
        continue;
      }
      compareOperation(baseOperation, currentOperation, `${method.toUpperCase()} ${route}`, issues);
    }
  }
  return issues;
}

const current = await generateSpec();
const operationCount = Object.values(asObject(current.paths) ?? {}).reduce<number>(
  (sum, methods) => sum + Object.keys(asObject(methods) ?? {}).length,
  0,
);

if (process.argv.includes("--update")) {
  writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`);
  console.log(`Updated ${baselinePath} with ${operationCount} operations.`);
} else {
  if (!existsSync(baselinePath)) {
    console.error(`Missing OpenAPI baseline at ${baselinePath}. Run pnpm openapi:update.`);
    process.exit(1);
  }
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as Json;
  const issues = breakingChanges(baseline, current);
  if (issues.length > 0) {
    console.error(`OpenAPI breaking changes (${issues.length}):\n- ${issues.join("\n- ")}`);
    process.exitCode = 1;
  } else {
    console.log(`OpenAPI contract: no breaking changes across ${operationCount} operations.`);
  }
}

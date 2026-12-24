import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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

export async function generateSpec(): Promise<Json> {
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

  for (const key of ["pattern", "format"] as const) {
    if (base[key] !== current[key] && (base[key] !== undefined || direction === "request")) {
      issues.push(
        `${path}: ${key} changed from ${JSON.stringify(base[key])} to ${JSON.stringify(current[key])}`,
      );
    }
  }
  if (direction === "request") {
    for (const key of ["minLength", "minimum"] as const) {
      const before = typeof base[key] === "number" ? (base[key] as number) : undefined;
      const after = typeof current[key] === "number" ? (current[key] as number) : undefined;
      if (before !== undefined && after !== undefined && after > before) {
        issues.push(`${path}: ${key} constraint tightened`);
      }
    }
    for (const key of ["maxLength", "maximum"] as const) {
      const before = typeof base[key] === "number" ? (base[key] as number) : undefined;
      const after = typeof current[key] === "number" ? (current[key] as number) : undefined;
      if (before !== undefined && after !== undefined && after < before) {
        issues.push(`${path}: ${key} constraint tightened`);
      }
    }
  }
  if (base.additionalProperties === true && current.additionalProperties === false) {
    issues.push(`${path}: additionalProperties became false`);
  }
  for (const unionKey of ["oneOf", "anyOf"] as const) {
    if (Array.isArray(base[unionKey])) {
      const currentOptions = Array.isArray(current[unionKey]) ? current[unionKey] : [];
      for (const option of base[unionKey] as unknown[]) {
        if (!currentOptions.some((candidate) => isDeepStrictEqual(candidate, option))) {
          issues.push(`${path}: ${unionKey} option removed`);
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

export function breakingChanges(base: Json, current: Json): string[] {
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

function baselineFromRef(ref: string): Json {
  const result = spawnSync("git", ["show", `${ref}:docs/openapi.json`], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`Could not read docs/openapi.json from ${ref}: ${result.stderr.trim()}`);
  }
  return JSON.parse(result.stdout) as Json;
}

async function main(): Promise<void> {
  const current = await generateSpec();
  const operationCount = Object.values(asObject(current.paths) ?? {}).reduce<number>(
    (sum, methods) => sum + Object.keys(asObject(methods) ?? {}).length,
    0,
  );

  if (process.argv.includes("--update")) {
    writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`Updated ${baselinePath} with ${operationCount} operations.`);
    return;
  }

  const baseIndex = process.argv.indexOf("--base");
  const baseRef = baseIndex >= 0 ? process.argv[baseIndex + 1] : process.env.OPENAPI_BASE_REF;
  let baseline: Json;
  let sourceLabel: string;
  if (baseRef) {
    try {
      baseline = baselineFromRef(baseRef);
      sourceLabel = `${baseRef}:docs/openapi.json`;
    } catch {
      // The first PR introducing the baseline has no copy on its base yet.
      baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as Json;
      sourceLabel = "docs/openapi.json (base ref has no baseline yet)";
    }
  } else {
    if (!existsSync(baselinePath)) {
      console.error(`Missing OpenAPI baseline at ${baselinePath}. Run pnpm openapi:update.`);
      process.exit(1);
    }
    baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as Json;
    sourceLabel = "docs/openapi.json";
  }
  const issues = breakingChanges(baseline, current);
  if (issues.length > 0) {
    console.error(
      `OpenAPI breaking changes vs ${sourceLabel} (${issues.length}):\n- ${issues.join("\n- ")}`,
    );
    process.exitCode = 1;
  } else {
    console.log(
      `OpenAPI contract: no breaking changes vs ${sourceLabel} across ${operationCount} operations.`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

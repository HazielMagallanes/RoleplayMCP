import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const rawRoot = join(repoRoot, ".coverage", "raw");
const outputRoot = join(repoRoot, "coverage");

interface Position {
  line: number;
  column: number | null;
}

interface Range {
  start: Position;
  end: Position;
}

interface FunctionMetadata {
  name: string;
  decl: Range;
  loc: Range;
  line: number;
}

interface BranchMetadata {
  type: string;
  line: number;
  loc?: Range;
  locations?: Range[];
}

interface FileCoverage {
  path: string;
  statementMap: Record<string, Range>;
  fnMap: Record<string, FunctionMetadata>;
  branchMap: Record<string, BranchMetadata>;
  s: Record<string, number>;
  f: Record<string, number>;
  b: Record<string, number[]>;
}

type CoverageFinal = Record<string, FileCoverage>;

interface Metric {
  covered: number;
  total: number;
  pct: number;
}

interface ScopeSummary {
  statements: Metric;
  branches: Metric;
  functions: Metric;
  lines: Metric;
}

interface Gate {
  statements: number;
  branches: number;
  functions: number;
  lines: number;
}

const EXCLUDED_FILES: Record<string, { reason: string; test: string }> = {
  "packages/contracts/src/index.ts": {
    reason: "Pure re-export barrel; contracts are covered through their owning modules.",
    test: "packages/contracts/test/*.test.ts",
  },
  "packages/core/src/index.ts": {
    reason: "Pure re-export barrel; core exports are covered through their owning modules.",
    test: "packages/core/test/*.test.ts",
  },
  "packages/mcp/src/index.ts": {
    reason: "Thin stdio process bootstrap; server behavior lives in server.ts and tools.",
    test: "tests/reliability/runtime-entrypoints.test.ts",
  },
  "packages/web/src/index.ts": {
    reason: "Thin web process bootstrap; app behavior lives in app.ts and routes.",
    test: "tests/reliability/runtime-entrypoints.test.ts",
  },
  "packages/ui/src/main.tsx": {
    reason: "Browser bootstrap that mounts App; UI behavior is covered in package tests.",
    test: "packages/ui/e2e/smoke.spec.ts",
  },
};

const SCOPES: Record<string, string[]> = {
  contracts: ["packages/contracts/src/"],
  core: ["packages/core/src/"],
  mcp: ["packages/mcp/src/"],
  ui: ["packages/ui/src/"],
  web: ["packages/web/src/"],
  installer: ["scripts/opencode/"],
  "roleplay-enforcer": [
    "integrations/opencode/plugins/roleplay-enforcer/logic.ts",
    "integrations/opencode/plugins/roleplay-enforcer/runtime.ts",
  ],
};

// Central gates replace per-package thresholds because root suites now
// contribute coverage to the same source files.
const GATES: Record<string, Gate> = {
  global: { statements: 100, branches: 100, functions: 100, lines: 100 },
  contracts: { statements: 100, branches: 100, functions: 100, lines: 100 },
  core: { statements: 100, branches: 100, functions: 100, lines: 100 },
  mcp: { statements: 100, branches: 100, functions: 100, lines: 100 },
  ui: { statements: 100, branches: 100, functions: 100, lines: 100 },
  web: { statements: 100, branches: 100, functions: 100, lines: 100 },
  installer: { statements: 100, branches: 100, functions: 100, lines: 100 },
  "roleplay-enforcer": { statements: 100, branches: 100, functions: 100, lines: 100 },
};

const RUNS: { name: string; args: string[] }[] = [
  {
    name: "contracts",
    args: ["--filter", "@roleplay/contracts", "exec", "vitest", "run", "--coverage"],
  },
  { name: "core", args: ["--filter", "@roleplay/core", "exec", "vitest", "run", "--coverage"] },
  { name: "ui", args: ["--filter", "@roleplay/ui", "exec", "vitest", "run", "--coverage"] },
  { name: "mcp", args: ["--filter", "@roleplay/mcp", "exec", "vitest", "run", "--coverage"] },
  { name: "web", args: ["--filter", "@roleplay/web", "exec", "vitest", "run", "--coverage"] },
  {
    name: "roleplay-enforcer",
    args: ["--filter", "roleplay-enforcer", "exec", "vitest", "run", "--coverage"],
  },
  { name: "installer", args: ["exec", "vitest", "run", "--coverage"] },
  {
    name: "suites",
    args: ["exec", "vitest", "run", "--config", "vitest.suites.config.ts", "--coverage"],
  },
];

function runCoverage(): void {
  rmSync(rawRoot, { recursive: true, force: true });
  mkdirSync(rawRoot, { recursive: true });
  for (const run of RUNS) {
    const reportDirectory = join(rawRoot, run.name);
    const result = spawnSync(
      "pnpm",
      [...run.args, "--coverage.reporter=json", `--coverage.reportsDirectory=${reportDirectory}`],
      { cwd: repoRoot, stdio: "inherit", env: process.env },
    );
    if (result.status !== 0) {
      throw new Error(
        `Coverage run "${run.name}" failed with status ${result.status ?? "unknown"}`,
      );
    }
  }
}

function posix(path: string): string {
  return path.split(sep).join("/");
}

function normalizePath(filePath: string): string {
  const absolute = isAbsolute(filePath) ? filePath : resolve(repoRoot, filePath);
  return posix(relative(repoRoot, absolute));
}

function isIncluded(filePath: string): boolean {
  if (Object.hasOwn(EXCLUDED_FILES, filePath)) return false;
  if (!/\.(?:ts|tsx)$/.test(filePath)) return false;
  if (/\.test\.(?:ts|tsx)$/.test(filePath) || filePath.endsWith(".d.ts")) return false;
  return Object.values(SCOPES).some((prefixes) =>
    prefixes.some((prefix) =>
      prefix.endsWith("/") ? filePath.startsWith(prefix) : filePath === prefix,
    ),
  );
}

function nextId(record: Record<string, unknown>): number {
  let maximum = -1;
  for (const key of Object.keys(record)) {
    const value = Number(key);
    if (Number.isInteger(value) && value > maximum) maximum = value;
  }
  return maximum + 1;
}

function statementSignature(metadata: unknown): string {
  const range = metadata as Range;
  return `${range.start.line}:${range.start.column}-${range.end.line}`;
}

function functionSignature(metadata: unknown): string {
  const fn = metadata as FunctionMetadata;
  return [
    fn.name,
    `${fn.decl.start.line}:${fn.decl.start.column}`,
    `${fn.loc.start.line}:${fn.loc.start.column}-${fn.loc.end.line}`,
  ].join("|");
}

function branchSignature(metadata: unknown): string {
  const branch = metadata as BranchMetadata;
  const locations = (branch.locations ?? [])
    .map((range) => `${range.start.line}:${range.start.column}-${range.end.line}`)
    .join(",");
  return `${branch.type}|${branch.line}|${locations}`;
}

function mergeNumberCategory(
  targetMap: Record<string, unknown>,
  targetCounts: Record<string, number>,
  sourceMap: Record<string, unknown>,
  sourceCounts: Record<string, number>,
  signatureOf: (metadata: unknown) => string,
): void {
  const bySignature = new Map<string, string>();
  for (const [key, metadata] of Object.entries(targetMap)) {
    bySignature.set(signatureOf(metadata), key);
  }
  let next = nextId(targetMap);
  for (const [key, metadata] of Object.entries(sourceMap)) {
    const signature = signatureOf(metadata);
    const existing = bySignature.get(signature);
    if (existing !== undefined) {
      targetCounts[existing] = (targetCounts[existing] ?? 0) + (sourceCounts[key] ?? 0);
    } else {
      const assigned = String(next);
      next += 1;
      targetMap[assigned] = metadata;
      targetCounts[assigned] = sourceCounts[key] ?? 0;
      bySignature.set(signature, assigned);
    }
  }
}

function mergeBranchCategory(
  targetMap: Record<string, unknown>,
  targetCounts: Record<string, number[]>,
  sourceMap: Record<string, unknown>,
  sourceCounts: Record<string, number[]>,
  signatureOf: (metadata: unknown) => string,
): void {
  const bySignature = new Map<string, string>();
  for (const [key, metadata] of Object.entries(targetMap)) {
    bySignature.set(signatureOf(metadata), key);
  }
  let next = nextId(targetMap);
  for (const [key, metadata] of Object.entries(sourceMap)) {
    const signature = signatureOf(metadata);
    const existing = bySignature.get(signature);
    const counts = sourceCounts[key] ?? [];
    if (existing !== undefined) {
      const target = targetCounts[existing] ?? [];
      const length = Math.max(target.length, counts.length);
      const combined: number[] = [];
      for (let index = 0; index < length; index += 1) {
        combined[index] = (target[index] ?? 0) + (counts[index] ?? 0);
      }
      targetCounts[existing] = combined;
    } else {
      const assigned = String(next);
      next += 1;
      targetMap[assigned] = metadata;
      targetCounts[assigned] = [...counts];
      bySignature.set(signature, assigned);
    }
  }
}

function sameNumericKeys(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => key in right) && leftKeys.every((key) => /^\d+$/.test(key));
}

function mergeFile(target: FileCoverage, incoming: FileCoverage): void {
  const targetStatements = target.statementMap as unknown as Record<string, unknown>;
  const incomingStatements = incoming.statementMap as unknown as Record<string, unknown>;
  if (sameNumericKeys(targetStatements, incomingStatements)) {
    for (const key of Object.keys(incoming.s)) {
      target.s[key] = (target.s[key] ?? 0) + (incoming.s[key] ?? 0);
    }
  } else {
    mergeNumberCategory(
      targetStatements,
      target.s,
      incomingStatements,
      incoming.s,
      statementSignature,
    );
  }

  const targetFunctions = target.fnMap as unknown as Record<string, unknown>;
  const incomingFunctions = incoming.fnMap as unknown as Record<string, unknown>;
  if (sameNumericKeys(targetFunctions, incomingFunctions)) {
    for (const key of Object.keys(incoming.f)) {
      target.f[key] = (target.f[key] ?? 0) + (incoming.f[key] ?? 0);
    }
  } else {
    mergeNumberCategory(
      targetFunctions,
      target.f,
      incomingFunctions,
      incoming.f,
      functionSignature,
    );
  }

  const targetBranches = target.branchMap as unknown as Record<string, unknown>;
  const incomingBranches = incoming.branchMap as unknown as Record<string, unknown>;
  if (sameNumericKeys(targetBranches, incomingBranches)) {
    for (const key of Object.keys(incoming.b)) {
      const left = target.b[key] ?? [];
      const right = incoming.b[key] ?? [];
      const length = Math.max(left.length, right.length);
      const combined: number[] = [];
      for (let index = 0; index < length; index += 1) {
        combined[index] = (left[index] ?? 0) + (right[index] ?? 0);
      }
      target.b[key] = combined;
    }
  } else {
    mergeBranchCategory(targetBranches, target.b, incomingBranches, incoming.b, branchSignature);
  }
}

function mergeCoverage(): CoverageFinal {
  const merged: CoverageFinal = {};
  if (!existsSync(rawRoot)) return merged;
  for (const entry of readdirSync(rawRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const reportPath = join(rawRoot, entry.name, "coverage-final.json");
    if (!existsSync(reportPath)) continue;
    const raw = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, FileCoverage>;
    for (const [rawPath, coverage] of Object.entries(raw)) {
      const normalized = normalizePath(coverage.path || rawPath);
      if (!isIncluded(normalized)) continue;
      const incoming: FileCoverage = { ...coverage, path: normalized };
      const existing = merged[normalized];
      if (existing) {
        mergeFile(existing, incoming);
      } else {
        merged[normalized] = structuredClone(incoming);
      }
    }
  }
  return merged;
}

function metric(covered: number, total: number): Metric {
  return { covered, total, pct: total === 0 ? 100 : (covered / total) * 100 };
}

function lineCounts(file: FileCoverage): Map<number, number> {
  const lines = new Map<number, number>();
  for (const [key, count] of Object.entries(file.s)) {
    const line = file.statementMap[key]?.start.line;
    if (line === undefined) continue;
    lines.set(line, (lines.get(line) ?? 0) + count);
  }
  return lines;
}

function summarizeFile(file: FileCoverage): ScopeSummary {
  const statements = Object.values(file.s);
  const functions = Object.values(file.f);
  const branches = Object.values(file.b).flat();
  const lines = lineCounts(file);
  const coveredLines = [...lines.values()].filter((count) => count > 0).length;
  return {
    statements: metric(statements.filter((count) => count > 0).length, statements.length),
    branches: metric(branches.filter((count) => count > 0).length, branches.length),
    functions: metric(functions.filter((count) => count > 0).length, functions.length),
    lines: metric(coveredLines, lines.size),
  };
}

function summarize(files: FileCoverage[]): ScopeSummary {
  const statements = files.map((file) => summarizeFile(file).statements);
  const branches = files.map((file) => summarizeFile(file).branches);
  const functions = files.map((file) => summarizeFile(file).functions);
  const lines = files.map((file) => summarizeFile(file).lines);
  const combine = (items: Metric[]): Metric =>
    metric(
      items.reduce((sum, item) => sum + item.covered, 0),
      items.reduce((sum, item) => sum + item.total, 0),
    );
  return {
    statements: combine(statements),
    branches: combine(branches),
    functions: combine(functions),
    lines: combine(lines),
  };
}

function writeLcov(files: CoverageFinal): void {
  const lines: string[] = [];
  for (const file of Object.values(files)) {
    lines.push("TN:");
    lines.push(`SF:${file.path}`);
    for (const [key, metadata] of Object.entries(file.fnMap)) {
      lines.push(`FN:${metadata.decl.start.line},${metadata.name}`);
      lines.push(`FNDA:${file.f[key] ?? 0},${metadata.name}`);
    }
    const functionCounts = Object.values(file.f);
    lines.push(`FNF:${functionCounts.length}`);
    lines.push(`FNH:${functionCounts.filter((count) => count > 0).length}`);
    for (const [key, metadata] of Object.entries(file.branchMap)) {
      const counts = file.b[key] ?? [];
      counts.forEach((count, index) => {
        lines.push(`BRDA:${metadata.line},0,${index},${count > 0 ? count : "-"}`);
      });
    }
    const branchCounts = Object.values(file.b).flat();
    lines.push(`BRF:${branchCounts.length}`);
    lines.push(`BRH:${branchCounts.filter((count) => count > 0).length}`);
    const lineHits = new Map<number, number>();
    for (const [key, count] of Object.entries(file.s)) {
      const line = file.statementMap[key]?.start.line;
      if (line === undefined) continue;
      lineHits.set(line, (lineHits.get(line) ?? 0) + count);
    }
    for (const [line, count] of [...lineHits.entries()].sort((a, b) => a[0] - b[0])) {
      lines.push(`DA:${line},${count}`);
    }
    lines.push(`LF:${lineHits.size}`);
    lines.push(`LH:${[...lineHits.values()].filter((count) => count > 0).length}`);
    lines.push("end_of_record");
  }
  writeFileSync(join(outputRoot, "lcov.info"), `${lines.join("\n")}\n`);
}

function format(summary: ScopeSummary): string {
  const pct = (value: Metric) =>
    `${value.pct.toFixed(1).padStart(5)}% (${value.covered}/${value.total})`;
  return [
    pct(summary.statements),
    pct(summary.branches),
    pct(summary.functions),
    pct(summary.lines),
  ].join("  ");
}

interface ChangedHunk {
  file: string;
  line: number;
}

function changedLines(baseRef: string): ChangedHunk[] {
  const mergeBaseResult = spawnSync("git", ["merge-base", baseRef, "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (mergeBaseResult.status !== 0) {
    throw new Error(
      `Could not find merge base for ${baseRef}: ${mergeBaseResult.stderr.trim() || "git failed"}`,
    );
  }
  const mergeBase = mergeBaseResult.stdout.trim();
  const diff = spawnSync(
    "git",
    [
      "diff",
      "--unified=0",
      "--no-color",
      mergeBase,
      "--",
      "packages",
      "scripts/opencode",
      "integrations/opencode/plugins/roleplay-enforcer",
    ],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  if (diff.status !== 0) throw new Error(`git diff failed: ${diff.stderr.trim()}`);
  const changed: ChangedHunk[] = [];
  let currentFile: string | null = null;
  for (const line of diff.stdout.split("\n")) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6);
      continue;
    }
    if (line.startsWith("+++ /dev/null")) {
      currentFile = null;
      continue;
    }
    if (!currentFile || !line.startsWith("@@ ")) continue;
    if (!isIncluded(currentFile)) continue;
    const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!match) continue;
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    for (let offset = 0; offset < count; offset += 1) {
      changed.push({ file: currentFile, line: start + offset });
    }
  }
  return changed;
}

function checkChangedLines(files: CoverageFinal, failures: string[]): string {
  const baseRef = process.env.COVERAGE_BASE_REF ?? "origin/main";
  const changed = changedLines(baseRef);
  if (changed.length === 0) return `Changed coverage (${baseRef}): no changed source lines`;
  let executable = 0;
  let covered = 0;
  let branchPaths = 0;
  let coveredBranchPaths = 0;
  const uncovered: string[] = [];
  const uncoveredBranches: string[] = [];
  const missingFiles = new Set<string>();
  for (const entry of changed) {
    const coverage = files[entry.file];
    if (!coverage) {
      missingFiles.add(entry.file);
      continue;
    }
    const lines = lineCounts(coverage);
    if (lines.has(entry.line)) {
      executable += 1;
      if ((lines.get(entry.line) ?? 0) > 0) covered += 1;
      else uncovered.push(`${entry.file}:${entry.line}`);
    }
    for (const [key, metadata] of Object.entries(coverage.branchMap)) {
      if (metadata.line !== entry.line) continue;
      const counts = coverage.b[key] ?? [];
      counts.forEach((count, index) => {
        branchPaths += 1;
        if (count > 0) coveredBranchPaths += 1;
        else uncoveredBranches.push(`${entry.file}:${entry.line}#${index}`);
      });
    }
  }
  if (missingFiles.size > 0) {
    failures.push(`changed files missing from merged coverage: ${[...missingFiles].join(", ")}`);
  }
  if (uncovered.length > 0) {
    const preview = uncovered.slice(0, 12).join(", ");
    failures.push(
      `changed-line coverage is ${covered}/${executable}; uncovered: ${preview}${uncovered.length > 12 ? ` (+${uncovered.length - 12} more)` : ""}`,
    );
  }
  if (uncoveredBranches.length > 0) {
    const preview = uncoveredBranches.slice(0, 12).join(", ");
    failures.push(
      `changed-branch coverage is ${coveredBranchPaths}/${branchPaths}; uncovered: ${preview}${uncoveredBranches.length > 12 ? ` (+${uncoveredBranches.length - 12} more)` : ""}`,
    );
  }
  const pct = executable === 0 ? 100 : (covered / executable) * 100;
  const branchPct = branchPaths === 0 ? 100 : (coveredBranchPaths / branchPaths) * 100;
  return `Changed coverage (${baseRef}): ${covered}/${executable} lines (${pct.toFixed(1)}%), ${coveredBranchPaths}/${branchPaths} branch paths (${branchPct.toFixed(1)}%)`;
}

interface CoverageAllowlist {
  files: Record<string, { reason: string; test: string }>;
}

function loadAllowlist(): CoverageAllowlist {
  const path = join(repoRoot, "scripts", "testing", "coverage-allowlist.json");
  if (!existsSync(path)) return { files: {} };
  return JSON.parse(readFileSync(path, "utf8")) as CoverageAllowlist;
}

function checkPerFile(
  files: CoverageFinal,
  failures: string[],
  allowlist: CoverageAllowlist,
): void {
  for (const [file, coverage] of Object.entries(files)) {
    const summary = summarizeFile(coverage);
    const missing: string[] = [];
    for (const key of ["statements", "branches", "functions", "lines"] as const) {
      if (summary[key].pct < 100) {
        missing.push(`${key} ${summary[key].covered}/${summary[key].total}`);
      }
    }
    if (missing.length === 0) continue;
    const waiver = allowlist.files[file];
    if (waiver) {
      if (!waiver.reason.trim() || !waiver.test.trim()) {
        failures.push(`${file}: invalid coverage allowlist entry`);
      }
      continue;
    }
    failures.push(`${file}: ${missing.join(", ")}`);
  }
}

function main(): void {
  if (!process.argv.includes("--merge-only")) runCoverage();
  const files = mergeCoverage();
  const fileList = Object.values(files);
  if (fileList.length === 0) throw new Error("No coverage files found to merge.");

  rmSync(outputRoot, { recursive: true, force: true });
  mkdirSync(outputRoot, { recursive: true });
  writeFileSync(join(outputRoot, "coverage-final.json"), JSON.stringify(files));
  writeLcov(files);

  const summaries: Record<string, ScopeSummary> = { global: summarize(fileList) };
  for (const [scope, prefixes] of Object.entries(SCOPES)) {
    summaries[scope] = summarize(
      fileList.filter((file) => prefixes.some((prefix) => file.path.startsWith(prefix))),
    );
  }
  writeFileSync(join(outputRoot, "coverage-summary.json"), JSON.stringify(summaries, null, 2));

  const table: string[] = [
    `${"Scope".padEnd(20)} ${"Statements".padEnd(21)}  ${"Branches".padEnd(21)}  ${"Functions".padEnd(21)}  Lines`,
  ];
  for (const [scope, summary] of Object.entries(summaries)) {
    table.push(`${scope.padEnd(20)} ${format(summary)}`);
  }
  const failures: string[] = [];
  let changedSummary: string | undefined;
  if (process.argv.includes("--changed")) {
    changedSummary = checkChangedLines(files, failures);
    table.push("", changedSummary);
  }
  if (process.argv.includes("--require-100")) {
    const before = failures.length;
    checkPerFile(files, failures, loadAllowlist());
    const perFileFailures = failures.slice(before);
    table.push(
      "",
      perFileFailures.length === 0
        ? "Per-file coverage: 100% statements, branches, functions and lines"
        : `Per-file coverage failures: ${perFileFailures.length} file(s) below 100%`,
    );
  }
  for (const [scope, gate] of Object.entries(GATES)) {
    const summary = summaries[scope];
    if (!summary) continue;
    for (const key of ["statements", "branches", "functions", "lines"] as const) {
      if (summary[key].pct + 1e-9 < gate[key]) {
        failures.push(`${scope} ${key}: ${summary[key].pct.toFixed(2)}% is below ${gate[key]}%`);
      }
    }
  }
  if (failures.length > 0) {
    table.push("", "Coverage gate failures:", ...failures.map((failure) => `- ${failure}`));
  }
  writeFileSync(join(outputRoot, "summary.txt"), `${table.join("\n")}\n`);
  console.log(table.join("\n"));
  if (failures.length > 0) process.exitCode = 1;
}

main();

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

interface MetricMap {
  statementMap: Record<string, { start: { line: number } }>;
  branchMap: Record<string, { line: number }>;
  fnMap: Record<string, { name: string; decl: { start: { line: number } } }>;
  s: Record<string, number>;
  b: Record<string, number[]>;
  f: Record<string, number>;
  path: string;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const coveragePath = join(repoRoot, "coverage", "coverage-final.json");
if (!existsSync(coveragePath)) {
  console.error("No merged coverage found. Run pnpm test:coverage first.");
  process.exit(1);
}

const data = JSON.parse(readFileSync(coveragePath, "utf8")) as Record<string, MetricMap>;
let totalStatements = 0;
let totalBranches = 0;
let totalFunctions = 0;
let incompleteFiles = 0;
const rows: string[] = [];

for (const [file, coverage] of Object.entries(data).sort(([left], [right]) =>
  left.localeCompare(right),
)) {
  const missingStatements = Object.entries(coverage.s)
    .filter(([, count]) => count === 0)
    .map(([key]) => coverage.statementMap[key]?.start.line ?? 0);
  const missingBranches: string[] = [];
  for (const [key, counts] of Object.entries(coverage.b)) {
    counts.forEach((count, index) => {
      if (count === 0) {
        missingBranches.push(`${coverage.branchMap[key]?.line ?? 0}#${index}`);
      }
    });
  }
  const missingFunctions = Object.entries(coverage.f)
    .filter(([, count]) => count === 0)
    .map(
      ([key]) =>
        `${coverage.fnMap[key]?.name ?? "anonymous"}@${coverage.fnMap[key]?.decl.start.line ?? 0}`,
    );
  if (
    missingStatements.length === 0 &&
    missingBranches.length === 0 &&
    missingFunctions.length === 0
  ) {
    continue;
  }
  incompleteFiles += 1;
  totalStatements += missingStatements.length;
  totalBranches += missingBranches.length;
  totalFunctions += missingFunctions.length;
  const relative = file.replace(`${repoRoot}/`, "");
  rows.push(
    `${relative}\n  statements: ${[...new Set(missingStatements)].join(", ") || "none"}\n  branches:   ${missingBranches.join(", ") || "none"}\n  functions:  ${missingFunctions.join(", ") || "none"}`,
  );
}

console.log(rows.join("\n"));
console.log(
  `\n${incompleteFiles} incomplete files; missing ${totalStatements} statements, ${totalBranches} branches and ${totalFunctions} functions.`,
);

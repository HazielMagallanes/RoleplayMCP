import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

interface Mutant {
  group: "fast" | "full";
  packageName: string;
  file: string;
  find: string;
  replace: string;
  tests: string[];
}

// Curated, fast, deterministic policy mutants. Each must survive zero runs.
const MUTANTS: Mutant[] = [
  {
    group: "fast",
    packageName: "@roleplay/contracts",
    file: "packages/contracts/src/common.ts",
    find: ".slice(0, 80)",
    replace: ".slice(0, 81)",
    tests: ["test/common.test.ts"],
  },
  {
    group: "fast",
    packageName: "@roleplay/contracts",
    file: "packages/contracts/src/common.ts",
    find: '.replace(/^-|-$/g, "")',
    replace: '.replace(/^$/g, "")',
    tests: ["test/common.test.ts"],
  },
  {
    group: "fast",
    packageName: "@roleplay/contracts",
    file: "packages/contracts/src/theme.ts",
    find: "return (lighter + 0.05) / (darker + 0.05);",
    replace: "return (lighter + 0.05) / (darker + 0.06);",
    tests: ["test/theme.test.ts"],
  },
  {
    group: "fast",
    packageName: "@roleplay/contracts",
    file: "packages/contracts/src/theme.ts",
    find: "if (textContrast < 4.5) {",
    replace: "if (textContrast < 3) {",
    tests: ["test/theme.test.ts"],
  },
  {
    group: "fast",
    packageName: "@roleplay/contracts",
    file: "packages/contracts/src/theme.ts",
    find: '? "#0b0b0c"\n    : "#ffffff";',
    replace: '? "#ffffff"\n    : "#ffffff";',
    tests: ["test/theme.test.ts", "test/properties.test.ts"],
  },
  {
    group: "fast",
    packageName: "@roleplay/core",
    file: "packages/core/src/utils.ts",
    find: "${value.slice(0, Math.max(0, maxChars - 1))}…",
    replace: "${value.slice(0, Math.max(0, maxChars))}…",
    tests: ["test/properties.test.ts"],
  },
  {
    group: "fast",
    packageName: "@roleplay/core",
    file: "packages/core/src/utils.ts",
    find: "return Math.min(max, Math.max(min, value));",
    replace: "return Math.max(min, value);",
    tests: ["test/properties.test.ts"],
  },
  {
    group: "fast",
    packageName: "@roleplay/core",
    file: "packages/core/src/utils.ts",
    find: 'return `%${value.replace(/[\\\\%_]/g, "\\\\$&")}%`;',
    replace: "return `%${value}%`;",
    tests: ["test/properties.test.ts"],
  },
  {
    group: "full",
    packageName: "@roleplay/core",
    file: "packages/core/src/media/download.ts",
    find: 'return parsed.range() === "unicast";',
    replace: 'return parsed.range() !== "unicast";',
    tests: ["test/media-download-boundaries.test.ts"],
  },
  {
    group: "full",
    packageName: "@roleplay/core",
    file: "packages/core/src/media/download.ts",
    find: 'if (hostname === "localhost" || hostname.endsWith(".localhost")) {',
    replace: 'if (hostname === "localhost") {',
    tests: ["test/media-download-boundaries.test.ts"],
  },
  {
    group: "full",
    packageName: "@roleplay/core",
    file: "packages/core/src/media/download.ts",
    find: "? host === entry.slice(2) || host.endsWith(entry.slice(1))",
    replace: "? host.startsWith(entry.slice(2))",
    tests: ["test/media-download-boundaries.test.ts"],
  },
];

function runTests(mutant: Mutant): boolean {
  const result = spawnSync(
    "pnpm",
    ["--filter", mutant.packageName, "exec", "vitest", "run", ...mutant.tests],
    { cwd: repoRoot, stdio: "pipe", encoding: "utf8" },
  );
  return result.status !== 0;
}

const full = process.argv.includes("--full");
const selected = full ? MUTANTS : MUTANTS.filter((mutant) => mutant.group === "fast");
let killedCount = 0;
for (const mutant of selected) {
  const path = join(repoRoot, mutant.file);
  const original = readFileSync(path, "utf8");
  const occurrences = original.split(mutant.find).length - 1;
  if (occurrences !== 1) {
    throw new Error(`Mutant target must occur once in ${mutant.file}; found ${occurrences}`);
  }
  const label = `${mutant.file}: ${mutant.find.replaceAll("\n", "\\n").slice(0, 60)}`;
  let killed: boolean;
  try {
    writeFileSync(path, original.replace(mutant.find, mutant.replace));
    killed = runTests(mutant);
  } finally {
    writeFileSync(path, original);
  }
  if (killed) killedCount += 1;
  console.log(`${killed ? "KILLED  " : "SURVIVED"} ${label}`);
}

const total = selected.length;
console.log(
  `Mutation score: ${killedCount}/${total} (${((killedCount / total) * 100).toFixed(1)}%)`,
);
if (killedCount !== total) {
  console.error("Surviving mutants must be covered by stronger behavioral assertions.");
  process.exitCode = 1;
}

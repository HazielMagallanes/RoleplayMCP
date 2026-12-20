import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

interface Mutant {
  file: string;
  find: string;
  replace: string;
  tests: string[];
}

// Targeted mutation checks for critical pure policy modules. These are small,
// fast and deterministic enough to run nightly and before release branches.
const MUTANTS: Mutant[] = [
  {
    file: "packages/contracts/src/common.ts",
    find: ".slice(0, 80)",
    replace: ".slice(0, 81)",
    tests: ["test/common.test.ts"],
  },
  {
    file: "packages/contracts/src/common.ts",
    find: '.replace(/^-|-$/g, "")',
    replace: '.replace(/^$/g, "")',
    tests: ["test/common.test.ts"],
  },
  {
    file: "packages/contracts/src/theme.ts",
    find: "return (lighter + 0.05) / (darker + 0.05);",
    replace: "return (lighter + 0.05) / (darker + 0.06);",
    tests: ["test/theme.test.ts"],
  },
  {
    file: "packages/contracts/src/theme.ts",
    find: "if (textContrast < 4.5) {",
    replace: "if (textContrast < 3) {",
    tests: ["test/theme.test.ts"],
  },
  {
    file: "packages/contracts/src/theme.ts",
    find: '? "#0b0b0c"\n    : "#ffffff";',
    replace: '? "#ffffff"\n    : "#ffffff";',
    tests: ["test/theme.test.ts", "test/properties.test.ts"],
  },
];

function runTests(tests: string[]): boolean {
  const result = spawnSync(
    "pnpm",
    ["--filter", "@roleplay/contracts", "exec", "vitest", "run", ...tests],
    { cwd: repoRoot, stdio: "pipe", encoding: "utf8" },
  );
  return result.status !== 0;
}

const results: { label: string; killed: boolean }[] = [];
for (const mutant of MUTANTS) {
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
    killed = runTests(mutant.tests);
  } finally {
    writeFileSync(path, original);
  }
  results.push({ label, killed });
  console.log(`${killed ? "KILLED  " : "SURVIVED"} ${label}`);
}

const killed = results.filter((result) => result.killed).length;
const total = results.length;
console.log(`Mutation score: ${killed}/${total} (${((killed / total) * 100).toFixed(1)}%)`);
if (killed !== total) {
  console.error("Surviving mutants must be covered by stronger behavioral assertions.");
  process.exitCode = 1;
}

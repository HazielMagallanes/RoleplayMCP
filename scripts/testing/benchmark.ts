import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_THEME,
  contrastRatio,
  slugify,
  themeContrastIssues,
} from "../../packages/contracts/src/index.js";
import { decodeTimestampCursor, encodeTimestampCursor } from "../../packages/core/src/utils.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

interface Benchmark {
  name: string;
  iterations: number;
  totalMs: number;
  opsPerSecond: number;
  p95Micros: number;
}

function measure(name: string, iterations: number, run: (index: number) => void): Benchmark {
  for (let index = 0; index < 100; index += 1) run(index);
  const samples: number[] = [];
  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    const sampleStarted = performance.now();
    run(index);
    samples.push((performance.now() - sampleStarted) * 1_000);
  }
  const totalMs = performance.now() - started;
  samples.sort((left, right) => left - right);
  const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] ?? 0;
  return {
    name,
    iterations,
    totalMs: Number(totalMs.toFixed(2)),
    opsPerSecond: Math.round(iterations / (totalMs / 1_000)),
    p95Micros: Number(p95.toFixed(3)),
  };
}

const cursorRows = Array.from({ length: 100 }, (_, index) => ({
  createdAt: new Date(1_700_000_000_000 + index * 1_000),
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
}));

const benchmarks: Benchmark[] = [
  measure("slugify", 2_000, (index) => {
    slugify(`  --Héllo, Wörld ${index}!!  `);
  }),
  measure("contrastRatio", 5_000, (index) => {
    contrastRatio(index % 2 === 0 ? "#8fa3b8" : "#e6e8ea", "#0f1115");
  }),
  measure("themeContrastIssues", 2_000, () => {
    themeContrastIssues(DEFAULT_THEME);
  }),
  measure("timestamp cursor round-trip", 5_000, (index) => {
    const row = cursorRows[index % cursorRows.length]!;
    decodeTimestampCursor(encodeTimestampCursor(row));
  }),
];

const table = benchmarks
  .map(
    (benchmark) =>
      `${benchmark.name.padEnd(28)} ${String(benchmark.opsPerSecond).padStart(9)} ops/s  p95 ${benchmark.p95Micros.toFixed(2).padStart(6)} µs`,
  )
  .join("\n");
console.log(`Pure hot-path benchmark (${new Date().toISOString()}):\n${table}`);

const outputDirectory = join(repoRoot, "performance-results");
mkdirSync(outputDirectory, { recursive: true });
writeFileSync(
  join(outputDirectory, "benchmark.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), benchmarks }, null, 2),
);

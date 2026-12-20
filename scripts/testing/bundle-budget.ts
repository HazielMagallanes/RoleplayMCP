import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const assetsDir = join(repoRoot, "packages", "ui", "dist", "assets");

const BUDGETS = {
  totalRawBytes: 1_100_000,
  totalGzipBytes: 300_000,
  largestChunkGzipBytes: 85_000,
};

if (!existsSync(assetsDir)) {
  console.error("UI build not found. Run `pnpm build` before the bundle budget check.");
  process.exit(1);
}

const assets = readdirSync(assetsDir)
  .filter((name) => name.endsWith(".js"))
  .map((name) => {
    const path = join(assetsDir, name);
    const raw = readFileSync(path);
    return {
      name,
      rawBytes: raw.byteLength,
      gzipBytes: gzipSync(raw, { level: 9 }).byteLength,
    };
  })
  .sort((left, right) => right.gzipBytes - left.gzipBytes);

if (assets.length === 0) {
  console.error("No JavaScript assets found in UI build.");
  process.exit(1);
}

const totalRawBytes = assets.reduce((sum, asset) => sum + asset.rawBytes, 0);
const totalGzipBytes = assets.reduce((sum, asset) => sum + asset.gzipBytes, 0);
const largest = assets[0];
if (!largest) throw new Error("No assets to report");

const format = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KiB`;
console.log(
  `UI JS budget: ${assets.length} chunks, ${format(totalRawBytes)} raw / ${format(totalGzipBytes)} gzip; largest ${largest.name} ${format(largest.gzipBytes)}`,
);
for (const asset of assets.slice(0, 8)) {
  console.log(
    `  ${asset.name.padEnd(48)} ${format(asset.rawBytes).padStart(10)}  ${format(asset.gzipBytes).padStart(10)} gzip`,
  );
}
console.log(`Checked ${relative(repoRoot, assetsDir)} ${JSON.stringify(BUDGETS)}`);

const failures: string[] = [];
if (totalRawBytes > BUDGETS.totalRawBytes) {
  failures.push(`total raw JS ${format(totalRawBytes)} > ${format(BUDGETS.totalRawBytes)}`);
}
if (totalGzipBytes > BUDGETS.totalGzipBytes) {
  failures.push(`total gzip JS ${format(totalGzipBytes)} > ${format(BUDGETS.totalGzipBytes)}`);
}
if (largest.gzipBytes > BUDGETS.largestChunkGzipBytes) {
  failures.push(
    `largest chunk ${largest.name} ${format(largest.gzipBytes)} > ${format(BUDGETS.largestChunkGzipBytes)}`,
  );
}
if (failures.length > 0) {
  console.error("Bundle budget failures:\n- " + failures.join("\n- "));
  process.exitCode = 1;
}

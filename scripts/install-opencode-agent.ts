import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyInstallPlan,
  buildInstallPlan,
  isOpenCodeRunning,
  resolveConfigDir,
} from "./opencode/installer.js";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const uninstall = args.includes("--uninstall");
const withPlugin = args.includes("--with-plugin");
const forceRunning = args.includes("--force-running");
const skipBuild = args.includes("--no-build");
const configDirArg = args
  .find((argument) => argument.startsWith("--config-dir="))
  ?.slice("--config-dir=".length);
const stateDirArg = args
  .find((argument) => argument.startsWith("--state-dir="))
  ?.slice("--state-dir=".length);
const configDir = resolveConfigDir(configDirArg);
const serviceRunning = (): boolean =>
  isOpenCodeRunning(stateDirArg ? { stateDir: stateDirArg } : {});

async function main(): Promise<void> {
  if (apply && serviceRunning() && !forceRunning) {
    throw new Error(
      "OpenCode is running. Close OpenCode (or stop the service) before applying, or pass --force-running.",
    );
  }

  if (apply && !uninstall && !skipBuild) {
    process.stdout.write("Building @roleplay/mcp...\n");
    execFileSync("pnpm", ["--filter", "@roleplay/mcp", "build"], {
      cwd: repoRoot,
      stdio: "inherit",
    });
  }

  const plan = await buildInstallPlan({
    repoRoot,
    configDir,
    withPlugin,
    uninstall,
  });
  const result = await applyInstallPlan(plan, {
    dryRun: !apply,
    forceRunning,
    isRunning: serviceRunning,
  });

  process.stdout.write(
    [
      `${apply ? "Applied" : "Dry run"} for ${configDir}`,
      `Config: ${plan.configFile} (${plan.configChanged ? "will update" : "unchanged"})`,
      `Plugin: ${withPlugin && !uninstall ? "enabled (auto-discovered, no config entry)" : "not installed"}`,
      ...plan.copies.map((copy) => `  copy ${copy.kind}: ${copy.destination}`),
      ...plan.removals.map((path) => `  remove: ${path}`),
      ...result.written.map((path) => `  wrote: ${path}`),
      ...result.backups.map((path) => `  backup: ${path}`),
      ...(apply ? [] : ["", "No files were written. Re-run with --apply after closing OpenCode."]),
      "",
    ].join("\n"),
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`OpenCode roleplay installer failed: ${String(error)}\n`);
  process.exitCode = 1;
});

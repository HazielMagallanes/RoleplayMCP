import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, cp, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "tsup";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const platformName = process.platform === "win32" ? "windows" : process.platform;
const nativeTarget = `${platformName}-${process.arch}`;

const POSTGRES_PACKAGES: Record<string, string> = {
  "linux-x64": "@embedded-postgres/linux-x64",
  "linux-arm64": "@embedded-postgres/linux-arm64",
  "darwin-x64": "@embedded-postgres/darwin-x64",
  "darwin-arm64": "@embedded-postgres/darwin-arm64",
  "windows-x64": "@embedded-postgres/windows-x64",
};

function argument(name: string, fallback?: string): string | undefined {
  const prefix = `--${name}=`;
  const raw = process.argv.find((value) => value.startsWith(prefix));
  return raw?.slice(prefix.length) ?? fallback;
}

function run(command: string, args: string[], cwd = repoRoot): void {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    env: process.env,
    shell: process.platform === "win32",
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with status ${result.status ?? "unknown"}`,
    );
  }
}

async function copyIfExists(source: string, destination: string): Promise<void> {
  if (existsSync(source)) await copyFile(source, destination);
}

async function main(): Promise<void> {
  const target = argument("target", nativeTarget)!;
  const outputRoot = resolve(argument("output-dir", join(repoRoot, "release"))!);
  const postgresPackage = POSTGRES_PACKAGES[target];
  if (!postgresPackage) {
    throw new Error(
      `Unsupported target "${target}". Supported targets: ${Object.keys(POSTGRES_PACKAGES).join(", ")}.`,
    );
  }
  if (target !== nativeTarget) {
    throw new Error(
      `Release bundles must be built natively for ${target}; this host is ${nativeTarget}.`,
    );
  }
  if (
    !existsSync(join(repoRoot, "packages", "web", "dist", "index.js")) ||
    !existsSync(join(repoRoot, "packages", "mcp", "dist", "index.js")) ||
    !existsSync(join(repoRoot, "packages", "ui", "dist", "index.html"))
  ) {
    throw new Error("Build artifacts are missing. Run `pnpm build` before packaging a release.");
  }

  const stage = await mkdtemp(join(tmpdir(), `roleplaymcp-release-${target}-`));
  try {
    for (const manifest of [
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "packages/contracts/package.json",
      "packages/core/package.json",
      "packages/mcp/package.json",
      "packages/ui/package.json",
      "packages/web/package.json",
      "integrations/opencode/plugins/roleplay-enforcer/package.json",
    ]) {
      const destination = join(stage, manifest);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(repoRoot, manifest), destination);
    }
    const workspace = await readFile(join(stage, "pnpm-workspace.yaml"), "utf8");
    await writeFile(
      join(stage, "pnpm-workspace.yaml"),
      `${workspace.trimEnd()}\nnodeLinker: hoisted\n`,
    );

    run(
      "pnpm",
      [
        "install",
        "--prod",
        "--frozen-lockfile",
        "--filter",
        "@roleplay/web...",
        "--filter",
        "@roleplay/mcp...",
      ],
      stage,
    );

    for (const path of [
      "packages/core/dist",
      "packages/core/drizzle",
      "packages/mcp/dist",
      "packages/web/dist",
      "packages/ui/dist",
      "integrations/opencode",
      "LICENSE",
    ]) {
      const destination = join(stage, path);
      await mkdir(dirname(destination), { recursive: true });
      await cp(join(repoRoot, path), destination, { recursive: true });
    }

    await build({
      entry: { cli: join(repoRoot, "scripts", "opencode", "cli.ts") },
      outDir: join(stage, "scripts", "opencode"),
      format: ["esm"],
      platform: "node",
      target: "node24",
      bundle: true,
      splitting: false,
      sourcemap: false,
      clean: false,
      dts: false,
      noExternal: [/^@roleplay\//, /^jsonc-parser$/],
      external: [
        /^@embedded-postgres\//,
        "sharp",
        "postgres",
        /^drizzle-orm/,
        "pino",
        "zod",
        "ipaddr.js",
        "uuidv7",
      ],
    });

    if (!existsSync(join(stage, "node_modules", postgresPackage))) {
      throw new Error(
        `The staged bundle is missing its bundled PostgreSQL package ${postgresPackage}.`,
      );
    }

    const nodeBinaryName = process.platform === "win32" ? "node.exe" : "node";
    const nodeDirectory = join(stage, "node", "bin");
    await mkdir(nodeDirectory, { recursive: true });
    const bundledNode = join(nodeDirectory, nodeBinaryName);
    await copyFile(process.execPath, bundledNode);
    if (process.platform !== "win32") await chmod(bundledNode, 0o755);
    const nodeRoot = resolve(dirname(process.execPath), "..");
    for (const candidate of [
      join(nodeRoot, "LICENSE"),
      join(nodeRoot, "LICENSE.md"),
      "/usr/share/licenses/nodejs/LICENSE",
    ]) {
      await copyIfExists(candidate, join(stage, "node", "LICENSE"));
    }

    await writeFile(
      join(stage, "THIRD_PARTY_NOTICES.md"),
      `# Third-party notices\n\nRoleplayMCP bundles Node.js (MIT-style license, see \`node/LICENSE\`) and native PostgreSQL binaries from the embedded-postgres binary packages (Apache License 2.0 / PostgreSQL License; see \`node_modules/@embedded-postgres/*/LICENSE.md\`). Other JavaScript dependencies and their licenses are installed under \`node_modules/\`.\n`,
    );

    const isWindows = target.startsWith("windows-");
    const extension = isWindows ? "zip" : "tar.gz";
    const archiveName = `roleplaymcp-${target}.${extension}`;
    const archivePath = join(outputRoot, archiveName);
    await mkdir(outputRoot, { recursive: true });
    if (isWindows) {
      run("tar", ["-a", "-cf", archivePath, "-C", stage, "."]);
    } else {
      run("tar", ["-czf", archivePath, "-C", stage, "."]);
    }
    const digest = createHash("sha256")
      .update(await readFile(archivePath))
      .digest("hex");
    await writeFile(`${archivePath}.sha256`, `${digest}  ${archiveName}\n`);
    process.stdout.write(`${archivePath}\nsha256 ${digest}\n`);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

await main();

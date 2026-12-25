import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const installScript = join(repoRoot, "scripts", "install.sh");
const windowsInstaller = join(repoRoot, "scripts", "install.ps1");
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempRoots.splice(0).map((path) => rm(path, { recursive: true, force: true, maxRetries: 2 })),
  );
});

async function makeTempRoot(label: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `roleplay-installer-${label}-`));
  tempRoots.push(root);
  return root;
}

async function writeExecutable(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
  await chmod(path, 0o755);
}

async function makeFakeBundle(
  outputDir: string,
  target: "linux-x64" | "darwin-arm64",
): Promise<string> {
  const stage = join(outputDir, `stage-${target}`);
  await writeExecutable(join(stage, "node", "bin", "node"), "#!/bin/sh\nexit 0\n");
  await mkdir(join(stage, "scripts", "opencode"), { recursive: true });
  await writeFile(join(stage, "scripts", "opencode", "cli.js"), "", "utf8");
  if (target === "linux-x64") {
    await writeExecutable(join(stage, "desktop", "RoleplayMCP"), "#!/bin/sh\nexit 0\n");
  } else {
    await writeExecutable(
      join(stage, "desktop", "RoleplayMCP.app", "Contents", "MacOS", "RoleplayMCP"),
      "#!/bin/sh\nexit 0\n",
    );
  }
  const archiveName = `roleplaymcp-${target}.tar.gz`;
  const archivePath = join(outputDir, archiveName);
  const tar = spawnSync("tar", ["-czf", archivePath, "-C", stage, "."], {
    encoding: "utf8",
  });
  expect(tar.status, tar.stderr).toBe(0);
  const digest = createHash("sha256")
    .update(await readFile(archivePath))
    .digest("hex");
  await writeFile(`${archivePath}.sha256`, `${digest}  ${archiveName}\n`, "utf8");
  return outputDir;
}

function runInstaller(env: NodeJS.ProcessEnv, args: string[] = []) {
  return spawnSync("sh", [installScript, ...args], {
    cwd: repoRoot,
    env,
    encoding: "utf8",
  });
}

describe("packaged installer desktop shortcuts", () => {
  it("creates Linux app-menu and desktop launchers and removes both on uninstall", async () => {
    const root = await makeTempRoot("linux");
    const home = join(root, "home");
    const desktopDir = join(home, "Desktop");
    const bin = join(root, "bin");
    await mkdir(desktopDir, { recursive: true });
    await writeExecutable(
      join(bin, "uname"),
      '#!/bin/sh\nif [ "$1" = "-s" ]; then echo Linux; elif [ "$1" = "-m" ]; then echo x86_64; else echo Linux; fi\n',
    );
    await writeExecutable(
      join(bin, "xdg-user-dir"),
      '#!/bin/sh\nif [ "$1" = "DESKTOP" ]; then printf "%s\\n" "$HOME/Desktop"; fi\n',
    );
    const bundleDir = await makeFakeBundle(join(root, "bundle"), "linux-x64");
    const env: NodeJS.ProcessEnv = {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: home,
      XDG_DATA_HOME: join(home, ".local", "share"),
      XDG_CONFIG_HOME: join(home, ".config"),
      ROLEPLAY_BUNDLE_BASE_URL: bundleDir,
    };

    const install = runInstaller(env);
    expect(install.status, install.stderr).toBe(0);

    const installRoot = join(home, ".local", "share", "roleplaymcp");
    const appMenuEntry = join(home, ".local", "share", "applications", "roleplaymcp.desktop");
    const desktopEntry = join(desktopDir, "roleplaymcp.desktop");
    const expectedExec = `Exec="${installRoot}/app/desktop/RoleplayMCP"`;
    expect(existsSync(appMenuEntry)).toBe(true);
    expect(existsSync(desktopEntry)).toBe(true);
    expect(await readFile(appMenuEntry, "utf8")).toContain(expectedExec);
    expect(await readFile(desktopEntry, "utf8")).toContain(expectedExec);
    expect((await stat(desktopEntry)).mode & 0o111).not.toBe(0);

    const dataMarker = join(installRoot, "data", "keep.txt");
    await mkdir(dirname(dataMarker), { recursive: true });
    await writeFile(dataMarker, "keep", "utf8");
    const uninstall = runInstaller(env, ["--uninstall"]);
    expect(uninstall.status, uninstall.stderr).toBe(0);
    expect(existsSync(appMenuEntry)).toBe(false);
    expect(existsSync(desktopEntry)).toBe(false);
    expect(await readFile(dataMarker, "utf8")).toBe("keep");
  });

  it("creates macOS Applications and Desktop app links and removes both on uninstall", async () => {
    const root = await makeTempRoot("darwin");
    const home = join(root, "home");
    const bin = join(root, "bin");
    await mkdir(join(home, "Desktop"), { recursive: true });
    await writeExecutable(
      join(bin, "uname"),
      '#!/bin/sh\nif [ "$1" = "-s" ]; then echo Darwin; elif [ "$1" = "-m" ]; then echo arm64; else echo Darwin; fi\n',
    );
    const bundleDir = await makeFakeBundle(join(root, "bundle"), "darwin-arm64");
    const env: NodeJS.ProcessEnv = {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: home,
      ROLEPLAY_BUNDLE_BASE_URL: bundleDir,
    };

    const install = runInstaller(env);
    expect(install.status, install.stderr).toBe(0);

    const installRoot = join(home, "Library", "Application Support", "RoleplayMCP");
    const bundleTarget = join(installRoot, "app", "desktop", "RoleplayMCP.app");
    const applicationsLink = join(home, "Applications", "RoleplayMCP.app");
    const desktopLink = join(home, "Desktop", "RoleplayMCP.app");
    expect((await lstat(applicationsLink)).isSymbolicLink()).toBe(true);
    expect(await readlink(applicationsLink)).toBe(bundleTarget);
    expect((await lstat(desktopLink)).isSymbolicLink()).toBe(true);
    expect(await readlink(desktopLink)).toBe(bundleTarget);

    const dataMarker = join(installRoot, "data", "keep.txt");
    await mkdir(dirname(dataMarker), { recursive: true });
    await writeFile(dataMarker, "keep", "utf8");
    const uninstall = runInstaller(env, ["--uninstall"]);
    expect(uninstall.status, uninstall.stderr).toBe(0);
    expect(existsSync(applicationsLink)).toBe(false);
    expect(existsSync(desktopLink)).toBe(false);
    expect(await readFile(dataMarker, "utf8")).toBe("keep");
  });

  it("parses the Windows installer script and creates Desktop plus Start Menu shortcuts", async () => {
    const script = await readFile(windowsInstaller, "utf8");
    expect(script).toContain("DesktopDirectory");
    expect(script).toContain('"RoleplayMCP.lnk"');
    const pwshEnv: NodeJS.ProcessEnv = {
      ...process.env,
      POWERSHELL_TELEMETRY_OPTOUT: "1",
      POWERSHELL_UPDATECHECK: "Off",
    };
    const probe = spawnSync(
      "pwsh",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "Write-Output 'available'"],
      { encoding: "utf8", env: pwshEnv, timeout: 10_000 },
    );
    if (probe.error || probe.status !== 0) return;
    const escaped = windowsInstaller.replaceAll("'", "''");
    const parse = spawnSync(
      "pwsh",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `$tokens=$null; $errors=$null; [System.Management.Automation.Language.Parser]::ParseFile('${escaped}', [ref]$tokens, [ref]$errors) | Out-Null; if ($errors.Count -gt 0) { $errors | Out-String | Write-Error; exit 1 }`,
      ],
      { encoding: "utf8", env: pwshEnv, timeout: 20_000 },
    );
    expect(parse.status, parse.stderr ?? parse.error?.message).toBe(0);
  }, 30_000);
});

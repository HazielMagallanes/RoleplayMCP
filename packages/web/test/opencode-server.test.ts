import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findFreePort } from "@roleplay/core";
import { ChatUnavailableError } from "../src/chat/errors.js";
import {
  OpenCodeServer,
  chatWorkspaceDirectory,
  locateOpenCodeBinary,
} from "../src/chat/opencode-server.js";
import { OpenCodeClient } from "../src/chat/opencode-client.js";

const tempDirs: string[] = [];
const servers: OpenCodeServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 2 })),
  );
});

async function tempDir(label: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `roleplay-opencode-${label}-`));
  tempDirs.push(dir);
  return dir;
}

async function writeExecutable(path: string, content: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content, "utf8");
  await chmod(path, 0o755);
}

async function fakeOpenCode(
  dir: string,
  behavior: "normal" | "crash" | "silent" | "ignore-term",
): Promise<string> {
  const path = join(dir, `opencode-${behavior}`);
  const script = `#!/usr/bin/env node
const fs = require("node:fs");
const http = require("node:http");
const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]);
if (process.env.FAKE_PID_FILE) fs.writeFileSync(process.env.FAKE_PID_FILE, String(process.pid));
if (process.env.FAKE_INFO_FILE) {
  fs.writeFileSync(process.env.FAKE_INFO_FILE, JSON.stringify({
    password: process.env.OPENCODE_PASSWORD,
    serverPassword: process.env.OPENCODE_SERVER_PASSWORD,
    token: process.env.ROLEPLAY_API_TOKEN ?? null,
  }));
}
const behavior = ${JSON.stringify(behavior)};
if (behavior === "crash") process.exit(2);
const expected = "Basic " + Buffer.from("opencode:" + process.env.OPENCODE_PASSWORD).toString("base64");
let server;
if (behavior !== "no-listen") {
  server = http.createServer((req, res) => {
    if (behavior !== "silent" && req.url === "/api/info") {
      const clean = req.headers.authorization === expected &&
        process.env.OPENCODE_SERVER_PASSWORD === process.env.OPENCODE_PASSWORD &&
        !process.env.ROLEPLAY_API_TOKEN;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: clean ? "fake-clean" : "unexpected" }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  });
  server.listen(port, "127.0.0.1");
}
if (behavior === "ignore-term") {
  process.on("SIGTERM", () => {});
} else {
  process.on("SIGTERM", () => {
    if (server) server.close(() => process.exit(0));
    else process.exit(0);
  });
}
`;
  await writeExecutable(path, script);
  return path;
}

function testEnv(binDir: string, home: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    PATH: `${binDir}${delimiter}${process.env.PATH ?? ""}`,
    HOME: home,
    ...extra,
  };
}

function expectProcessGone(pid: number): void {
  expect(() => process.kill(pid, 0)).toThrow();
}

describe("locateOpenCodeBinary", () => {
  it("resolves overrides, PATH entries and platform-specific common locations", async () => {
    const root = await tempDir("locate");
    const missing = join(root, "missing");
    expect(() => locateOpenCodeBinary({ ROLEPLAY_OPENCODE_BIN: missing }, "linux", [])).toThrow(
      ChatUnavailableError,
    );

    const executable = join(root, "custom-opencode");
    await writeExecutable(executable, "#!/bin/sh\nexit 0\n");
    expect(locateOpenCodeBinary({ ROLEPLAY_OPENCODE_BIN: executable }, "linux", [])).toBe(
      executable,
    );

    const first = join(root, "first");
    const second = join(root, "second");
    await mkdir(join(first, "opencode"), { recursive: true });
    await mkdir(second, { recursive: true });
    const nonExecutable = join(first, "opencode-file");
    await writeFile(nonExecutable, "x", "utf8");
    await mkdir(join(first, "skip"), { recursive: true });
    await writeFile(join(first, "skip", "opencode"), "x", "utf8");
    const pathBinary = join(second, "opencode");
    await writeExecutable(pathBinary, "#!/bin/sh\nexit 0\n");
    expect(
      locateOpenCodeBinary({ PATH: [first, first, second].join(delimiter) }, "linux", []),
    ).toBe(pathBinary);

    const home = join(root, "home", ".opencode", "bin");
    await writeExecutable(join(home, "opencode"), "#!/bin/sh\nexit 0\n");
    expect(locateOpenCodeBinary({ PATH: "", HOME: join(root, "home") }, "linux")).toBe(
      join(home, "opencode"),
    );

    const userProfile = join(root, "profile");
    await writeExecutable(join(userProfile, ".opencode", "bin", "opencode.exe"), "x");
    expect(
      locateOpenCodeBinary({ USERPROFILE: userProfile }, "win32", [
        join(userProfile, ".opencode", "bin"),
      ]),
    ).toBe(join(userProfile, ".opencode", "bin", "opencode.exe"));

    const localAppData = join(root, "local");
    await writeExecutable(join(localAppData, "Programs", "opencode", "opencode.exe"), "x");
    expect(locateOpenCodeBinary({ LOCALAPPDATA: localAppData }, "win32")).toBe(
      join(localAppData, "Programs", "opencode", "opencode.exe"),
    );

    expect(() => locateOpenCodeBinary({}, "linux", [])).toThrow(/not found/i);
    expect(() =>
      locateOpenCodeBinary({ ROLEPLAY_OPENCODE_BIN: join(root, "opencode") }, "win32", []),
    ).toThrow(ChatUnavailableError);
  });
});

describe("OpenCodeServer", () => {
  it("starts a loopback server with a private password, reuses it, and stops it", async () => {
    const root = await tempDir("start");
    const workspace = join(root, "workspace");
    const binDir = join(root, "bin");
    const home = join(root, "home");
    const pidFile = join(root, "pid");
    const infoFile = join(root, "info.json");
    await mkdir(workspace, { recursive: true });
    await mkdir(home, { recursive: true });
    await writeExecutable(
      join(binDir, "opencode"),
      await readFile(await fakeOpenCode(root, "normal"), "utf8"),
    );
    const server = new OpenCodeServer({
      cwd: workspace,
      env: testEnv(binDir, home, {
        FAKE_PID_FILE: pidFile,
        FAKE_INFO_FILE: infoFile,
        ROLEPLAY_API_TOKEN: "must-not-leak",
      }),
    });
    servers.push(server);
    const [first, second] = await Promise.all([server.ensureStarted(), server.ensureStarted()]);
    expect(first).toEqual(second);
    expect(first.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const third = await server.ensureStarted();
    expect(third).toEqual(first);

    const client = new OpenCodeClient(first);
    await expect(client.info()).resolves.toEqual({ version: "fake-clean" });
    const info = JSON.parse(await readFile(infoFile, "utf8")) as {
      password: string;
      serverPassword: string;
      token: string | null;
    };
    expect(info.password).toBe(info.serverPassword);
    expect(info.password.length).toBeGreaterThan(20);
    expect(info.token).toBeNull();
    const pid = Number(await readFile(pidFile, "utf8"));
    await server.stop();
    expectProcessGone(pid);
    await server.stop();
  });

  it("forces termination when the server ignores SIGTERM", async () => {
    const root = await tempDir("force");
    const workspace = join(root, "workspace");
    await mkdir(workspace, { recursive: true });
    const binary = await fakeOpenCode(root, "ignore-term");
    const pidFile = join(root, "pid");
    const server = new OpenCodeServer({
      cwd: workspace,
      binary,
      env: testEnv(join(root, "bin"), join(root, "home"), { FAKE_PID_FILE: pidFile }),
      startupTimeoutMs: 2_000,
      stopTimeoutMs: 50,
      findPort: findFreePort,
    });
    servers.push(server);
    await server.ensureStarted();
    const pid = Number(await readFile(pidFile, "utf8"));
    await server.stop();
    expectProcessGone(pid);
  });

  it("reports a missing binary and an early exit", async () => {
    const root = await tempDir("failures");
    const workspace = join(root, "workspace");
    await mkdir(workspace, { recursive: true });
    const missing = new OpenCodeServer({
      cwd: workspace,
      binary: join(root, "missing-opencode"),
      findPort: findFreePort,
    });
    servers.push(missing);
    await expect(missing.ensureStarted()).rejects.toThrow(/could not be started/i);

    const crashBinary = await fakeOpenCode(root, "crash");
    const crashing = new OpenCodeServer({
      cwd: workspace,
      binary: crashBinary,
      env: testEnv(join(root, "bin"), join(root, "home")),
      startupTimeoutMs: 2_000,
      findPort: findFreePort,
    });
    servers.push(crashing);
    await expect(crashing.ensureStarted()).rejects.toThrow(/exited before becoming ready/i);
  });

  it("times out when the server never becomes ready", async () => {
    const root = await tempDir("timeout");
    const workspace = join(root, "workspace");
    await mkdir(workspace, { recursive: true });
    const silentBinary = await fakeOpenCode(root, "silent");
    const server = new OpenCodeServer({
      cwd: workspace,
      binary: silentBinary,
      env: testEnv(join(root, "bin"), join(root, "home")),
      startupTimeoutMs: 150,
      stopTimeoutMs: 500,
      findPort: findFreePort,
    });
    servers.push(server);
    await expect(server.ensureStarted()).rejects.toThrow(/timed out waiting for opencode/i);
  });

  it("derives the safe workspace directory from the imports directory", () => {
    expect(chatWorkspaceDirectory("/home/user/roleplay/data/imports")).toBe("/home/user/roleplay");
  });
});

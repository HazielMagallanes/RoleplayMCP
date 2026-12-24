import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as NodeFsPromises from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const statControl = vi.hoisted(() => ({ target: "", code: "" }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFsPromises>();
  return {
    ...actual,
    stat: async (path: string) => {
      if (statControl.target && path.endsWith(statControl.target)) {
        const code = statControl.code;
        statControl.target = "";
        throw Object.assign(new Error("simulated stat failure"), { code });
      }
      return actual.stat(path);
    },
  };
});

import { LocalMediaStore } from "../src/media/store.js";

let root: string;
let store: LocalMediaStore;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "roleplay-store-"));
  store = new LocalMediaStore(root);
  statControl.target = "";
  statControl.code = "";
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("LocalMediaStore edge paths", () => {
  it("rejects path traversal and cleans temporary files when rename fails", async () => {
    expect(() => store.resolvePath("../outside")).toThrow(/escapes/);
    expect(store.resolvePath("")).toBe(root);

    await mkdir(store.resolvePath("portrait/aa/target"), { recursive: true });
    await expect(store.put("portrait/aa/target", Buffer.from("data"))).rejects.toThrow();
    const entries = await readdir(store.resolvePath("portrait/aa"));
    expect(entries).toEqual(["target"]);
  });

  it("lists only complete variant directories and skips non-directory entries", async () => {
    await mkdir(store.resolvePath("portrait/aa/valid"), { recursive: true });
    await writeFile(store.resolvePath("portrait/aa/valid/full.webp"), "image");
    await writeFile(store.resolvePath("root-file.txt"), "file");
    await writeFile(store.resolvePath("portrait/kind-file.txt"), "file");
    await writeFile(store.resolvePath("portrait/aa/prefix-file.txt"), "file");
    await mkdir(store.resolvePath("portrait/aa/empty"), { recursive: true });
    await mkdir(store.resolvePath("portrait/aa/nested/sub"), { recursive: true });

    const directories = await store.listDirectories();
    expect(directories.map((entry) => entry.path)).toEqual(["portrait/aa/valid"]);
    expect(directories[0]?.modifiedAt).toBeInstanceOf(Date);
  });

  it("ignores directories removed mid-scan and rethrows other stat failures", async () => {
    await mkdir(store.resolvePath("portrait/aa/race"), { recursive: true });
    await writeFile(store.resolvePath("portrait/aa/race/full.webp"), "image");

    statControl.target = "portrait/aa/race";
    statControl.code = "ENOENT";
    expect(await store.listDirectories()).toEqual([]);

    statControl.target = "portrait/aa/race";
    statControl.code = "EACCES";
    await expect(store.listDirectories()).rejects.toMatchObject({ code: "EACCES" });
  });
});

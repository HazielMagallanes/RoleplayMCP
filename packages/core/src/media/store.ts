import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

export interface MediaStore {
  put(relativePath: string, data: Buffer): Promise<void>;
  get(relativePath: string): Promise<Buffer>;
  exists(relativePath: string): Promise<boolean>;
  remove(relativePath: string): Promise<void>;
  removeDirectory(relativePath: string): Promise<void>;
  resolvePath(relativePath: string): string;
  /** Maintenance hook for disk reconciliation; adapters may omit it. */
  listDirectories?: () => Promise<Array<{ path: string; modifiedAt: Date }>>;
}

export class LocalMediaStore implements MediaStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
    mkdirSync(this.root, { recursive: true });
  }

  resolvePath(relativePath: string): string {
    const target = resolve(this.root, relativePath);
    if (target !== this.root && !target.startsWith(`${this.root}${sep}`)) {
      throw new Error("Media path escapes the media directory.");
    }
    return target;
  }

  async put(relativePath: string, data: Buffer): Promise<void> {
    const target = this.resolvePath(relativePath);
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.tmp-${process.pid}-${randomUUID()}`;
    await writeFile(temporary, data);
    try {
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async get(relativePath: string): Promise<Buffer> {
    return readFile(this.resolvePath(relativePath));
  }

  async exists(relativePath: string): Promise<boolean> {
    try {
      await access(this.resolvePath(relativePath));
      return true;
    } catch {
      return false;
    }
  }

  async remove(relativePath: string): Promise<void> {
    await rm(this.resolvePath(relativePath), { force: true });
  }

  async removeDirectory(relativePath: string): Promise<void> {
    await rm(this.resolvePath(relativePath), { recursive: true, force: true });
  }

  async listDirectories(): Promise<Array<{ path: string; modifiedAt: Date }>> {
    const directories: Array<{ path: string; modifiedAt: Date }> = [];
    const kinds = await readdir(this.root, { withFileTypes: true });
    for (const kind of kinds) {
      if (!kind.isDirectory()) continue;
      const prefixes = await readdir(this.resolvePath(kind.name), { withFileTypes: true });
      for (const prefix of prefixes) {
        if (!prefix.isDirectory()) continue;
        const hashes = await readdir(this.resolvePath(`${kind.name}/${prefix.name}`), {
          withFileTypes: true,
        });
        for (const hash of hashes) {
          if (!hash.isDirectory()) continue;
          const key = `${kind.name}/${prefix.name}/${hash.name}`;
          const files = await readdir(this.resolvePath(key), { withFileTypes: true });
          if (files.some((file) => file.isFile())) {
            try {
              const info = await stat(this.resolvePath(key));
              directories.push({ path: key, modifiedAt: info.mtime });
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            }
          }
        }
      }
    }
    return directories;
  }
}

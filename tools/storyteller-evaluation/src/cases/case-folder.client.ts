import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { FolderEntry } from './case.types.js';

/** Reads the `content` folder, and follows no symbolic link below the folder that it lists. */
export class CaseFolderClient {
  constructor(private readonly root: string) {}

  /** Everything below a folder, by its path from there, in the order of the paths. */
  async listTree(folder: string): Promise<FolderEntry[]> {
    const top = join(this.root, folder);
    const found = await readdir(top, { recursive: true, withFileTypes: true });
    return found
      .map((entry) => ({
        path: relative(top, join(entry.parentPath, entry.name)),
        kind: this.readKind(entry),
      }))
      .toSorted((one, other) => (one.path < other.path ? -1 : 1));
  }

  async readText(path: string): Promise<string> {
    return await readFile(join(this.root, path), 'utf8');
  }

  private readKind(entry: Dirent): FolderEntry['kind'] {
    if (entry.isDirectory()) {
      return 'folder';
    }
    return entry.isFile() ? 'file' : 'other';
  }
}

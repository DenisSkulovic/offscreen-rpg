import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The repository root, found from this file's folder, in the sources and in build/ alike. */
function findRoot(from: string): string {
  for (let dir = from; dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      return dir;
    }
  }
  throw new Error(`no repository root above ${from}`);
}

export const REPO_ROOT = findRoot(import.meta.dirname);

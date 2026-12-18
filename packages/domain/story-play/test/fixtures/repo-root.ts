import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The repository root, found from the compiled file's folder whatever the build depth. */
function findRoot(from: string): string {
  for (let dir = from; dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      return dir;
    }
  }
  throw new Error(`no repository root above ${from}`);
}

export const REPO_ROOT = findRoot(__dirname);

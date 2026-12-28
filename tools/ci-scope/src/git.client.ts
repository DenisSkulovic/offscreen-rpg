import { execFileSync } from 'node:child_process';

/** The first parent of a pull request's merge commit. */
const BASE = 'HEAD^1';

export class GitClient {
  /** The files that differ from the base, one a line; a moved file counts at both its places. */
  readChangedFiles(): string {
    return this.run('diff', '--name-only', '--no-renames', BASE, 'HEAD');
  }

  checkOutBase(): void {
    this.run('checkout', '--quiet', BASE);
  }

  private run(...args: string[]): string {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  }
}

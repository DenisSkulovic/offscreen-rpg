import type { GitClient } from './git.client.ts';
import {
  changesCi,
  jobsFor,
  reachedBy,
  SUITES,
  toHashes,
  type Hashes,
} from './scope.rules.ts';
import type { TurboClient } from './turbo.client.ts';

export interface Decision {
  reached: string[];
  /** How many suites there are. */
  all: number;
  /** Why the base could not be compared, so that every suite is reached. */
  fallback?: unknown;
  jobs: ReturnType<typeof jobsFor>;
  /** The outputs of the job. */
  lines: string[];
}

export class ScopeService {
  private readonly turbo: Pick<TurboClient, 'readTasks'>;
  private readonly git: Pick<GitClient, 'readChangedFiles' | 'checkOutBase'>;

  constructor(
    turbo: Pick<TurboClient, 'readTasks'>,
    git: Pick<GitClient, 'readChangedFiles' | 'checkOutBase'>,
  ) {
    this.turbo = turbo;
    this.git = git;
  }

  /** The jobs that this checkout needs; it leaves the base checked out when it read it. */
  decide(isEverything: boolean): Decision {
    const after = this.readHashes();
    const { hashes, fallback } = isEverything
      ? { hashes: {} }
      : this.readBase();
    const reached = reachedBy(hashes, after);
    const jobs = jobsFor(reached);
    return {
      reached,
      all: Object.keys(after).length,
      fallback,
      jobs,
      lines: Object.entries(jobs).map(
        ([name, value]) => `${name}=${JSON.stringify(value)}`,
      ),
    };
  }

  private readHashes(): Hashes {
    return toHashes(this.turbo.readTasks(SUITES));
  }

  /** The hashes on the base; none when CI itself changed or the base cannot be read. */
  private readBase(): { hashes: Hashes; fallback?: unknown } {
    try {
      if (changesCi(this.git.readChangedFiles())) {
        return { hashes: {} };
      }
      this.git.checkOutBase();
      return { hashes: this.readHashes() };
    } catch (error) {
      return { hashes: {}, fallback: error };
    }
  }
}

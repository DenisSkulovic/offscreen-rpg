import type { GitClient } from './git.client.ts';
import type { jobsFor } from './scope.rules.ts';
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
    throw new Error('not built', {
      cause: [isEverything, this.turbo, this.git],
    });
  }
}

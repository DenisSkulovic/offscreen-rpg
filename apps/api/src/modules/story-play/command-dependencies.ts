import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { LaunchDeps } from '@offscreen/story-play/commands';
import {
  startAdmitted,
  type StartAdmittedDeps,
} from '@offscreen/story-play/execution';
import { inspectionLaunchDeps } from '@offscreen/story-play/inspection';
import { DATABASE } from '../../database-token.js';
import { RefusalError } from '../../http/refusal-codes.js';
import {
  STORY_RUNTIME_DEPENDENCIES,
  type StoryRuntimeDependencies,
} from './story-play.providers.js';

type Receipt = Parameters<typeof startAdmitted>[0];

/**
 * Quotes and commands exist only with both a writer and somewhere to start: a quote that could
 * never be admitted, or an admission nothing starts, is refused before any effect.
 */
@Injectable()
export class CommandDependencies {
  private readonly logger = new Logger('StoryCommands');

  constructor(
    @Inject(STORY_RUNTIME_DEPENDENCIES)
    private readonly runtimeDependencies: StoryRuntimeDependencies,
    @Inject(DATABASE) private readonly database: Database,
  ) {}

  requireConfigured(): {
    readonly deps: LaunchDeps & { readonly ttlSeconds: number };
    readonly start: (receipt: Receipt) => Promise<void>;
  } {
    const {
      writer,
      execution,
      keys,
      hints,
      release,
      quoteTtlSeconds,
      inspection,
    } = this.runtimeDependencies;
    if (
      !writer ||
      !execution ||
      !keys ||
      !release ||
      quoteTtlSeconds === undefined
    ) {
      throw new RefusalError('unavailable');
    }
    const startDeps: StartAdmittedDeps = {
      ...execution,
      db: this.database.db,
      // The swallowed error is not logged: it may carry arbitrary text.
      log: (message) => this.logger.warn(message),
    };
    return {
      deps: {
        ...writer,
        ...inspectionLaunchDeps(inspection),
        keys,
        hints,
        release,
        ttlSeconds: quoteTtlSeconds,
      },
      /** The admission is committed: `startAdmitted` never rejects. */
      start: (receipt) => startAdmitted(receipt, startDeps),
    };
  }
}

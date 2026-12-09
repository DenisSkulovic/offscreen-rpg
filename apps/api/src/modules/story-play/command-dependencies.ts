import { Inject, Injectable } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import type { LaunchDeps } from '@offscreen/story-play/commands';
import {
  startAdmitted,
  type StartAdmittedDeps,
} from '@offscreen/story-play/execution';
import { inspectionLaunchDeps } from '@offscreen/story-play/inspection';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { DATABASE, LOGGER } from '../../database-token.js';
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
  constructor(
    @Inject(STORY_RUNTIME_DEPENDENCIES)
    private readonly runtimeDependencies: StoryRuntimeDependencies,
    @Inject(DATABASE) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger | undefined,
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
      // Neither argument is logged: only this fixed text reaches the record. The Nest
      // logger is not used because it replaces every message with `nest warning`.
      log: () =>
        this.logger?.warn(
          'story play attempt start failed; left to the reconciler',
        ),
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
      // Returning says the start was asked for, not that a Workflow is running.
      start: (receipt) =>
        traceOperation('story.request_attempt_start', () =>
          startAdmitted(receipt, startDeps),
        ),
    };
  }
}

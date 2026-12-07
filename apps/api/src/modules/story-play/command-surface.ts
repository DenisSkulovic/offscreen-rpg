import { Inject, Injectable, Logger } from '@nestjs/common';
import type { LaunchDeps } from '@offscreen/story-play/admission';
import { RefusalError } from '../../http/refusal-codes.js';
import {
  START_ATTEMPT,
  STORY_SURFACE,
  type StartAttempt,
  type StorySurface,
} from './story-surface.js';

/**
 * Quotes and commands exist only with both a writer and a starter: a quote that could never be
 * admitted, or an admission nothing starts, is refused before any effect.
 */
@Injectable()
export class CommandSurface {
  private readonly logger = new Logger('StoryCommands');

  constructor(
    @Inject(STORY_SURFACE) private readonly surface: StorySurface,
    @Inject(START_ATTEMPT) private readonly startAttempt?: StartAttempt,
  ) {}

  require(): {
    readonly deps: LaunchDeps & { readonly ttlSeconds: number };
    readonly start: (attemptId: string | null) => Promise<void>;
  } {
    const { writer, keys, hints, release, quoteTtlSeconds } = this.surface;
    const start = this.startAttempt;
    if (!writer || !start) throw new RefusalError('unavailable');
    return {
      deps: {
        ...writer,
        keys,
        hints,
        release,
        ttlSeconds: quoteTtlSeconds,
      },
      /** The admission is committed: a failed start never changes the response. */
      start: async (attemptId: string | null): Promise<void> => {
        if (attemptId === null) return;
        try {
          await start(attemptId);
        } catch {
          this.logger.warn('attempt start failed');
        }
      },
    };
  }
}

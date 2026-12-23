import { SetMetadata, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import type { Response } from 'express';
import { RefusalError } from '../problems/refusal.errors.js';
import { STORY_WORK } from './rate-limit.rules.js';

/** Marks a route that creates a story or starts Storyteller work. */
export const StoryWork = () => SetMetadata(STORY_WORK, true);

/** Runs after the global `AuthGuard`, so a signed-in caller is counted by account. */
export class RateLimitGuard extends ThrottlerGuard {
  protected override throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    context
      .switchToHttp()
      .getResponse<Response>()
      .setHeader('Retry-After', String(Math.max(1, detail.timeToBlockExpire)));
    throw new RefusalError('rate_limited');
  }
}

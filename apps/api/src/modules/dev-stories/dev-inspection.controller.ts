import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Req,
  Sse,
  SseSignal,
  UseGuards,
  type MessageEvent,
} from '@nestjs/common';
import type { Auth } from '@offscreen/authn';
import type { Observable } from 'rxjs';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthOperations } from '../auth/auth-operations.js';
import {
  AUTH,
  sessionStillCurrent,
  type AuthenticatedRequest,
} from '../auth/auth.guard.js';
import { OwnerQueryTagGuard, OwnerTagGuard } from '../auth/owner-tag.guard.js';
import { messages, served } from '../story-play/story-play.http.js';
import { DEV_INSPECTION, type DevInspection } from './dev-stories.providers.js';

const PRIVATE_NO_STORE = 'private, no-store';

/** Development inspection: every denial is the one `not_found` (SP-140 to SP-143). */
@Controller('dev')
@UseGuards(OwnerTagGuard)
export class DevInspectionController {
  constructor(
    @Inject(DEV_INSPECTION) private readonly dev: DevInspection,
    @Inject(AUTH) private readonly auth: Auth,
    private readonly sessions: AuthOperations,
  ) {}

  /** What the allowlist offers this user; it says nothing about any story. */
  @Get('capabilities')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  capabilities(@Req() request: AuthenticatedRequest) {
    return { inspect: this.dev.inspectors.includes(request.user.id) };
  }

  @Get('stories/:storyId/steps')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  async steps(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
  ): Promise<unknown> {
    return served(
      await this.dev.inspection.listSteps({ userId: request.user.id }, storyId),
    );
  }

  /** The live model output of one attempt, one `message` event per batch. */
  @Sse('stories/:storyId/attempts/:attemptId/preview')
  @UseGuards(OwnerQueryTagGuard)
  async preview(
    @Req() request: AuthenticatedRequest,
    @Param('attemptId', { schema: uuidParam, pipes: [VALIDATE] })
    attemptId: string,
    @SseSignal() signal: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    const response = request.res;
    if (!response) {
      throw new RefusalError('unavailable');
    }
    const abort = new AbortController();
    signal.addEventListener(
      'abort',
      () => {
        abort.abort();
      },
      { once: true },
    );
    const batches = served(
      await this.dev.inspection.preview(
        { userId: request.user.id },
        attemptId,
        abort.signal,
      ),
    );
    return messages(batches, (text) => ({ text }), {
      response,
      abort,
      stillCurrent: sessionStillCurrent(this.auth, this.sessions, request),
    });
  }
}

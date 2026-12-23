import {
  Controller,
  Inject,
  Param,
  Req,
  Sse,
  SseSignal,
  UseGuards,
  type MessageEvent,
} from '@nestjs/common';
import { SessionService } from '@offscreen/authn';
import type { StoryPlay } from '@offscreen/story-play';
import type { Observable } from 'rxjs';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthOperations } from '../auth/auth-operations.js';
import {
  sessionStillCurrent,
  type AuthenticatedRequest,
} from '../auth/auth.guard.js';
import { OwnerQueryTagGuard } from '../auth/owner-tag.guard.js';
import { messages, served } from './story-play.http.js';
import { STORY_PLAY } from './story-play.providers.js';

/** `EventSource` sends no header, so this controller has no header guard: the owner tag is `?owner=`. */
@Controller('stories')
export class StoryEventsController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
    @Inject(SessionService) private readonly identity: SessionService,
    private readonly sessions: AuthOperations,
  ) {}

  /** Authorization and the subscription limits are decided before any header is written. */
  @Sse(':storyId/events')
  @UseGuards(OwnerQueryTagGuard)
  async events(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @SseSignal() signal: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    const play = this.storyPlay;
    if (play === undefined) {
      throw new RefusalError('unavailable');
    }
    const response = request.res;
    if (!response) {
      throw new RefusalError('unavailable');
    }
    const abort = new AbortController();
    const end = (): void => {
      abort.abort();
    };
    signal.addEventListener('abort', end, { once: true });
    const notices = served(
      await play.progress.subscribe(
        { userId: request.user.id },
        storyId,
        abort.signal,
      ),
    );
    return messages(notices, ({ storyId: id }) => ({ storyId: id }), {
      response,
      abort,
      stillCurrent: sessionStillCurrent(this.identity, this.sessions, request),
    });
  }
}

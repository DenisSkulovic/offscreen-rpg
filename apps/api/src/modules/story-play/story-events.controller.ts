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
import type { StoryPlay } from '@offscreen/story-play';
import type { Observable } from 'rxjs';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerQueryTagGuard } from '../auth/owner-tag.guard.js';
import { SessionCheckService } from '../auth/session-check.service.js';
import { EventStream } from './event-stream.state.js';
import { served } from './refusal.mapper.js';
import { STORY_PLAY } from './story-play.providers.js';

/** `EventSource` sends no header, so this controller has no header guard: the owner tag is `?owner=`. */
@Controller('stories')
export class StoryEventsController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
    private readonly checks: SessionCheckService,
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
    const stream = new EventStream({
      response,
      abort,
      stillCurrent: this.checks.stillStands(request),
    });
    return stream.messages(notices, ({ storyId: id }) => ({ storyId: id }));
  }
}

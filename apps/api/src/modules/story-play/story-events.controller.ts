import { z } from 'zod';
import {
  Controller,
  Inject,
  Param,
  Req,
  Sse,
  SseSignal,
  type MessageEvent,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import type { Observable } from 'rxjs';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerQueryTag } from '../auth/owner-tag.guard.js';
import { SessionCheckService } from '../auth/session-check.service.js';
import { EventStreamDrain } from './event-stream-drain.state.js';
import { EventStream } from './event-stream.state.js';
import { requireStoryPlay, served } from './refusal.mapper.js';
import { STORY_PLAY } from './story-play.providers.js';
import { StreamFiguresClient } from './stream-figures.client.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeMedia } from '../../openapi/route-description.mapper.js';

/** A notice names the story and nothing else (SP-100). */
const changeNotice = z.strictObject({ storyId: z.string() });

/** `EventSource` sends no header, so this controller has no header guard: the owner tag is `?owner=`. */
@ApiTags('Stories')
@Controller('stories')
export class StoryEventsController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
    private readonly checks: SessionCheckService,
    private readonly drain: EventStreamDrain,
    private readonly figures: StreamFiguresClient,
  ) {}

  /** Authorization and the subscription limits are decided before any header is written. */
  @Sse(':storyId/events')
  @RequireOwnerQueryTag()
  @DescribeMedia({
    summary: 'Streams a notice whenever a story changes',
    details:
      'A notice carries no content: read the story again. An event named `alive`, with empty data, says only that the stream lives.',
    media: 'text/event-stream',
    data: changeNotice,
    refuses: ['not_found', 'rate_limited'],
  })
  async events(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @SseSignal() signal: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    const play = requireStoryPlay(this.storyPlay);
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
        this.checks.stillStands(request),
      ),
    );
    const stream = new EventStream({
      response,
      abort,
      drain: this.drain.signal,
      figures: this.figures,
      kind: 'participant',
    });
    return stream.messages(notices, (item) =>
      item === 'alive'
        ? { type: 'alive', data: '' }
        : { data: { storyId: item.storyId } },
    );
  }
}

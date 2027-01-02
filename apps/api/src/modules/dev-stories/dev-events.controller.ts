import { inspectionFrameSchema } from '@offscreen/story-play/schemas';
import {
  Controller,
  Inject,
  Param,
  Query,
  Req,
  Sse,
  SseSignal,
  type MessageEvent,
} from '@nestjs/common';
import type { InspectionFrame } from '@offscreen/story-play/schemas';
import type { Observable } from 'rxjs';
import { z } from 'zod';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerQueryTag } from '../auth/owner-tag.guard.js';
import { SessionCheckService } from '../auth/session-check.service.js';
import { EventStreamDrain } from '../story-play/event-stream-drain.state.js';
import { EventStream } from '../story-play/event-stream.state.js';
import { served } from '../story-play/refusal.mapper.js';
import { StreamFiguresClient } from '../story-play/stream-figures.client.js';
import { DevFrames } from './dev-frames.state.js';
import { DEV_INSPECTION } from './dev-stories.providers.js';
import type { DevInspection } from '../story-play/story-play.providers.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeMedia } from '../../openapi/route-description.mapper.js';

/** `owner` is the stream's owner-tag query field (`EventSource` sends no header). */
const eventsQuery = z.strictObject({
  owner: z.string().min(1),
  attempt: uuidParam.optional(),
});
type EventsQuery = z.infer<typeof eventsQuery>;

/**
 * One stream for the workbench: `ready` (with the request's owner tag), `changed` per commit,
 * `heartbeat`, and the preview batches of the attempt named by `attempt` (SP-148, SP-149).
 */
@ApiTags('Local inspection')
@Controller('dev/stories')
export class DevEventsController {
  constructor(
    @Inject(DEV_INSPECTION) private readonly dev: DevInspection,
    private readonly checks: SessionCheckService,
    private readonly drain: EventStreamDrain,
    private readonly figures: StreamFiguresClient,
  ) {}

  @Sse(':storyId/events')
  @RequireOwnerQueryTag()
  @DescribeMedia({
    summary: 'Streams changes and live previews of a story',
    media: 'text/event-stream',
    data: inspectionFrameSchema,
    refuses: ['not_found'],
  })
  async events(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Query({ schema: eventsQuery, pipes: [VALIDATE] }) query: EventsQuery,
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
    const developer = { userId: request.user.id };
    const changes = served(
      await this.dev.inspection.events(developer, storyId, abort.signal),
    );
    const frames = new DevFrames(query.owner, abort);
    const others: AsyncIterable<InspectionFrame>[] = [];
    if (query.attempt !== undefined) {
      const previews = await this.dev.inspection.preview(
        developer,
        query.attempt,
        abort.signal,
      );
      others.push(
        'refused' in previews
          ? frames.previewUnavailable()
          : frames.previews(previews, query.attempt),
      );
    }
    const stream = new EventStream({
      response,
      abort,
      drain: this.drain.signal,
      figures: this.figures,
      kind: 'developer',
    });
    return stream.messages(
      frames.admitted(
        frames.interleave(frames.changes(changes), others),
        this.checks.stillStands(request),
      ),
      (frame) => ({ data: frame }),
    );
  }
}

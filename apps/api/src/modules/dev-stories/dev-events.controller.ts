import {
  Controller,
  Inject,
  Param,
  Query,
  Req,
  Sse,
  SseSignal,
  UseGuards,
  type MessageEvent,
} from '@nestjs/common';
import { SessionService } from '@offscreen/authn';
import type { InspectionFrame } from '@offscreen/story-play/schemas';
import type { Observable } from 'rxjs';
import { z } from 'zod';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthOperations } from '../auth/auth-operations.js';
import {
  sessionStillCurrent,
  type AuthenticatedRequest,
} from '../auth/auth.guard.js';
import { OwnerQueryTagGuard } from '../auth/owner-tag.guard.js';
import { messages, served } from '../story-play/story-play.http.js';
import {
  frames,
  heartbeats,
  interleave,
  previewFrames,
  single,
} from './dev-frames.js';
import { DEV_INSPECTION, type DevInspection } from './dev-stories.providers.js';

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
@Controller('dev/stories')
export class DevEventsController {
  constructor(
    @Inject(DEV_INSPECTION) private readonly dev: DevInspection,
    @Inject(SessionService) private readonly identity: SessionService,
    private readonly sessions: AuthOperations,
  ) {}

  @Sse(':storyId/events')
  @UseGuards(OwnerQueryTagGuard)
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
    const sources: AsyncIterable<InspectionFrame>[] = [
      frames(changes, query.owner),
      heartbeats(abort.signal),
    ];
    if (query.attempt !== undefined) {
      const previews = await this.dev.inspection.preview(
        developer,
        query.attempt,
        abort.signal,
      );
      sources.push(
        'refused' in previews
          ? single({ type: 'preview-unavailable' })
          : previewFrames(previews, query.attempt),
      );
    }
    return messages(interleave(sources), (frame) => frame, {
      response,
      abort,
      stillCurrent: sessionStillCurrent(this.identity, this.sessions, request),
    });
  }
}

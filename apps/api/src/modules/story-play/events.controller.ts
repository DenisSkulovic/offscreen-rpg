import { once } from 'node:events';
import type { BeforeApplicationShutdown } from '@nestjs/common';
import {
  Controller,
  Inject,
  type MessageEvent,
  Param,
  Req,
  Sse,
  SseSignal,
  UseGuards,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  openPlayerStream,
  readPlayerPhase,
  type PlayerStream,
} from '@offscreen/story-play/progress';
import type { PlayerEvent } from '@offscreen/story-play/schemas';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { DATABASE } from '../../database-token.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import type { Auth } from '@offscreen/authn';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports -- Nest DI metadata
import { AuthOperations } from '../auth/auth-operations.js';
import {
  AUTH,
  AuthGuard,
  sessionStillCurrent,
  type AuthenticatedRequest,
} from '../auth/auth.guard.js';
import { OwnerQueryTagGuard } from '../auth/owner-tag.guard.js';
import {
  STORY_RUNTIME_DEPENDENCIES,
  STREAM_LIMITS,
  type StoryRuntimeDependencies,
  type StreamLimits,
} from './story-play.providers.js';

/** Player events carry no id; the empty one stops Nest from numbering them. */
const frame = (event: PlayerEvent): MessageEvent =>
  event.type === 'heartbeat'
    ? ({ comment: 'heartbeat' } as unknown as MessageEvent)
    : { type: event.type, id: '', data: event };

/**
 * Pulls only while the socket accepts bytes, so a slow consumer fills the package's bounded
 * queue and is ended there instead of buffering without limit here.
 */
function messages(
  stream: PlayerStream,
  response: Response,
): Observable<MessageEvent> {
  return new Observable((subscriber) => {
    const gone = new AbortController();
    void (async () => {
      for await (const event of stream) {
        subscriber.next(frame(event));
        if (response.writableNeedDrain) {
          await once(response, 'drain', { signal: gone.signal }).catch(
            () => undefined,
          );
        }
      }
      subscriber.complete();
    })().catch(() => {
      gone.abort();
      stream.close();
      if (!subscriber.closed) {
        subscriber.complete();
      }
    });
    return () => {
      gone.abort();
      stream.close();
    };
  });
}

@Controller('stories')
export class EventsController implements BeforeApplicationShutdown {
  private readonly open = new Set<PlayerStream>();

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STORY_RUNTIME_DEPENDENCIES)
    private readonly runtimeDependencies: StoryRuntimeDependencies,
    @Inject(STREAM_LIMITS) private readonly limits: StreamLimits,
    @Inject(AUTH) private readonly auth: Auth,
    private readonly sessions: AuthOperations,
  ) {}

  /** Authorization and the stream caps are decided before any header is written. */
  @Sse(':storyId/events')
  @UseGuards(AuthGuard, OwnerQueryTagGuard)
  async events(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @SseSignal() signal: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    const { subscriber } = this.runtimeDependencies;
    if (!subscriber) {
      throw new RefusalError('unavailable');
    }
    const stream = await openPlayerStream(
      {
        db: this.database.db,
        subscriber,
        readPhase: readPlayerPhase,
        limits: this.limits,
        verifySession: sessionStillCurrent(this.auth, this.sessions, request),
      },
      { userId: request.user.id },
      storyId,
      request.user.ownerTag,
    );
    this.open.add(stream);
    const end = () => {
      this.open.delete(stream);
      stream.close();
    };
    // A client that left while the stream was opening never subscribes it.
    if (signal.aborted) {
      end();
    } else {
      signal.addEventListener('abort', end, { once: true });
    }
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- prior SSE handler contract
    return messages(stream, request.res!);
  }

  /** An open stream would keep the server from draining. */
  beforeApplicationShutdown(): void {
    for (const stream of this.open) {
      stream.close();
    }
  }
}

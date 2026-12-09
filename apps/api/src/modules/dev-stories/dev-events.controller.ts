import { once } from 'node:events';
import {
  type BeforeApplicationShutdown,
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
import { createStreamLimits } from '@offscreen/story-play/progress';
import type { DevStream } from '@offscreen/story-play/inspection';
import { devCursorPattern } from '@offscreen/story-play/schemas';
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
import { concealed, requestCorrelation } from './dev-stories-http.js';
import {
  DEV_OPERATIONS,
  DEV_STORY_DEPENDENCIES,
  type DevOperations,
  type DevStoryDependencies,
} from './dev-stories.providers.js';

/** Pulls only while the socket accepts bytes, as the player stream does. */
function messages(
  stream: DevStream,
  response: Response,
  resumedFrom: string,
): Observable<MessageEvent> {
  return new Observable((subscriber) => {
    const gone = new AbortController();
    // Nest writes an `id:` line for every frame, and an empty one erases the browser's
    // `Last-Event-ID`. So each frame repeats the position of the last timeline row, which
    // only a timeline row advances and a snapshot discards.
    let id = resumedFrom;
    void (async () => {
      for await (const event of stream) {
        if (event.type === 'timeline') {
          id = event.id;
        } else if (event.type === 'snapshot') {
          id = '';
        }
        subscriber.next(
          event.type === 'heartbeat'
            ? ({ comment: 'heartbeat' } as unknown as MessageEvent)
            : { type: event.type, id, data: event },
        );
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

@Controller('dev/stories')
export class DevEventsController implements BeforeApplicationShutdown {
  private readonly open = new Set<DevStream>();
  private readonly limits = createStreamLimits();

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(DEV_STORY_DEPENDENCIES)
    private readonly dependencies: DevStoryDependencies,
    @Inject(DEV_OPERATIONS) private readonly operations: DevOperations,
    @Inject(AUTH) private readonly auth: Auth,
    private readonly sessions: AuthOperations,
  ) {}

  /** Authority, its audit row and the caps are decided before any header is written. */
  @Sse(':storyId/events')
  @UseGuards(AuthGuard, OwnerQueryTagGuard)
  async events(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @SseSignal() signal: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    const { subscriber, previewSubscriber, inspection } = this.dependencies;
    if (!subscriber) {
      throw new RefusalError('unavailable');
    }
    const header = request.headers['last-event-id'];
    const lastEventId = typeof header === 'string' ? header : undefined;
    const stream = await concealed(() =>
      this.operations.openDevStream(
        {
          db: this.database.db,
          inspection,
          subscriber,
          previewSubscriber,
          verifySession: sessionStillCurrent(this.auth, this.sessions, request),
          readEvents: this.operations.readDevEvents,
          limits: this.limits,
        },
        { userId: request.user.id },
        storyId,
        lastEventId,
        {
          owner: request.user.ownerTag,
          requestCorrelation: requestCorrelation(),
        },
      ),
    );
    this.open.add(stream);
    const end = () => {
      this.open.delete(stream);
      stream.close();
    };
    if (signal.aborted) {
      end();
    } else {
      signal.addEventListener('abort', end, { once: true });
    }
    return messages(
      stream,
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- prior SSE handler contract
      request.res!,
      devCursorPattern.test(lastEventId ?? '')
        ? // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- pattern match implies defined id
          lastEventId!
        : '',
    );
  }

  beforeApplicationShutdown(): void {
    for (const stream of this.open) {
      stream.close();
    }
  }
}

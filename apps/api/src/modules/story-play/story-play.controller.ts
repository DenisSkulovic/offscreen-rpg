import { once } from 'node:events';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Sse,
  SseSignal,
  UseGuards,
  type MessageEvent,
} from '@nestjs/common';
import type { Auth } from '@offscreen/authn';
import type { Refusal, StoryPlay } from '@offscreen/story-play/renewal';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { z } from 'zod';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { StoryWork } from '../../http/rate-limit.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthOperations } from '../auth/auth-operations.js';
import {
  AUTH,
  sessionStillCurrent,
  type AuthenticatedRequest,
} from '../auth/auth.guard.js';
import { OwnerQueryTagGuard, OwnerTagGuard } from '../auth/owner-tag.guard.js';
import { STORY_PLAY } from './story-play.providers.js';

const numberParam = z.coerce.number().int().min(1);
const cursorQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  before: z.string().min(1).max(512).optional(),
});
const libraryQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  versionId: z.uuid().optional(),
});
type CursorQuery = z.infer<typeof cursorQuery>;
type LibraryQuery = z.infer<typeof libraryQuery>;

const isRefusal = (value: unknown): value is Refusal =>
  typeof value === 'object' && value !== null && 'refused' in value;

/** The method's success value, or the refusal the error filter renders through the table. */
function served<T>(result: T | Refusal): T {
  if (!isRefusal(result)) {
    return result;
  }
  const extra =
    result.refused === 'daily_steps_used_up'
      ? { until: result.until }
      : undefined;
  if (result.refused === 'maximum_changed') {
    throw new RefusalError(result.refused, { maximum: result.maximum });
  }
  throw new RefusalError(result.refused, extra);
}

/** Pulls only while the socket accepts bytes, so a slow reader never buffers here. */
function messages(
  notices: AsyncIterable<{ storyId: string }>,
  response: Response,
  abort: AbortController,
  stillCurrent: () => Promise<boolean>,
): Observable<MessageEvent> {
  return new Observable((subscriber) => {
    void (async () => {
      for await (const notice of notices) {
        if (!(await stillCurrent())) {
          break;
        }
        subscriber.next({ data: { storyId: notice.storyId } });
        if (response.writableNeedDrain) {
          await once(response, 'drain', { signal: abort.signal }).catch(
            () => undefined,
          );
        }
      }
      subscriber.complete();
    })().catch(() => {
      if (!subscriber.closed) {
        subscriber.complete();
      }
    });
    return () => {
      abort.abort();
    };
  });
}

/** Every route authenticates, calls one Story Play method and maps its refusal (API-31 to API-34). */
@Controller('stories')
@UseGuards(OwnerTagGuard)
export class StoryPlayController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
    @Inject(AUTH) private readonly auth: Auth,
    private readonly sessions: AuthOperations,
  ) {}

  private play(): StoryPlay {
    if (this.storyPlay === undefined) {
      throw new RefusalError('unavailable');
    }
    return this.storyPlay;
  }

  @Post()
  @StoryWork()
  @HttpCode(202)
  async start(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<unknown> {
    const play = this.play();
    return served(
      await traceOperation('story.start', () =>
        play.start({ userId: request.user.id }, body),
      ),
    );
  }

  @Get('starts/:clientKey')
  async readStart(
    @Req() request: AuthenticatedRequest,
    @Param('clientKey') clientKey: string,
  ): Promise<unknown> {
    return this.play().readStart({ userId: request.user.id }, clientKey);
  }

  @Post(':storyId/passages/:number/choice')
  @StoryWork()
  @HttpCode(202)
  async choose(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] })
    passage: number,
    @Body() body: unknown,
  ): Promise<unknown> {
    const play = this.play();
    const input = typeof body === 'object' && body !== null ? body : {};
    return served(
      await traceOperation('story.choose', () =>
        play.choose(
          { userId: request.user.id },
          { ...input, storyId, passage },
        ),
      ),
    );
  }

  @Post(':storyId/attempts/:attemptId/retry')
  @StoryWork()
  @HttpCode(202)
  async retry(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('attemptId', { schema: uuidParam, pipes: [VALIDATE] })
    attemptId: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    const play = this.play();
    const input = typeof body === 'object' && body !== null ? body : {};
    return served(
      await traceOperation('story.retry', () =>
        play.retry(
          { userId: request.user.id },
          { ...input, storyId, attemptId },
        ),
      ),
    );
  }

  @Get()
  async list(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: cursorQuery, pipes: [VALIDATE] }) query: CursorQuery,
  ): Promise<unknown> {
    return served(
      await this.play().listStories({ userId: request.user.id }, query.cursor),
    );
  }

  @Get(':storyId')
  async read(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
  ): Promise<unknown> {
    return served(
      await this.play().readStory({ userId: request.user.id }, storyId),
    );
  }

  @Get(':storyId/passages')
  async passages(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Query({ schema: cursorQuery, pipes: [VALIDATE] }) query: CursorQuery,
  ): Promise<unknown> {
    return served(
      await this.play().listPassages(
        { userId: request.user.id },
        storyId,
        query.before,
      ),
    );
  }

  @Get(':storyId/passages/:number')
  async passage(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] }) number: number,
  ): Promise<unknown> {
    return served(
      await this.play().readPassage(
        { userId: request.user.id },
        storyId,
        number,
      ),
    );
  }

  @Get(':storyId/passages/:number/library')
  async library(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] })
    passage: number,
    @Query({ schema: cursorQuery, pipes: [VALIDATE] }) query: CursorQuery,
  ): Promise<unknown> {
    return served(
      await this.play().readLibrary(
        { userId: request.user.id },
        {
          storyId,
          passage,
          ...(query.cursor !== undefined && { cursor: query.cursor }),
        },
      ),
    );
  }

  @Get(':storyId/passages/:number/library/:documentId')
  async libraryDocument(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] })
    passage: number,
    @Param('documentId', { schema: uuidParam, pipes: [VALIDATE] })
    documentId: string,
    @Query({ schema: libraryQuery, pipes: [VALIDATE] }) query: LibraryQuery,
  ): Promise<unknown> {
    return served(
      await this.play().readLibraryDocument(
        { userId: request.user.id },
        {
          storyId,
          passage,
          documentId,
          ...(query.versionId !== undefined && { versionId: query.versionId }),
        },
      ),
    );
  }

  @Get(':storyId/passages/:number/library/:documentId/history')
  async libraryHistory(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] })
    passage: number,
    @Param('documentId', { schema: uuidParam, pipes: [VALIDATE] })
    documentId: string,
  ): Promise<unknown> {
    return served(
      await this.play().readLibraryHistory(
        { userId: request.user.id },
        { storyId, passage, documentId },
      ),
    );
  }

  /** Authorization and the subscription limits are decided before any header is written. */
  @Sse(':storyId/events')
  @UseGuards(OwnerQueryTagGuard)
  async events(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @SseSignal() signal: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    const play = this.play();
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
      await play.subscribe({ userId: request.user.id }, storyId, abort.signal),
    );
    return messages(
      notices,
      response,
      abort,
      sessionStillCurrent(this.auth, this.sessions, request),
    );
  }
}

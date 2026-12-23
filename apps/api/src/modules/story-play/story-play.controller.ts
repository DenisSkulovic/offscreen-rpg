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
  UseGuards,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { StoryWork } from '../../http/limits/rate-limit.guard.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import { served } from './refusal.mapper.js';
import {
  cursorQuery,
  numberParam,
  type CursorQuery,
} from './story-play.schema.js';
import { STORY_PLAY } from './story-play.providers.js';

/** Every route authenticates, calls one Story Play method and maps its refusal (API-31 to API-34). */
@Controller('stories')
@UseGuards(OwnerTagGuard)
export class StoryPlayController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
    private readonly operations: OperationTraceClient,
  ) {}

  private play(): StoryPlay {
    if (this.storyPlay === undefined) {
      throw new RefusalError('unavailable');
    }
    return this.storyPlay;
  }

  /** A start that was admitted has a valid body, so its key is a string. */
  private clientKeyOf(body: unknown): string {
    return typeof body === 'object' &&
      body !== null &&
      'clientKey' in body &&
      typeof body.clientKey === 'string'
      ? body.clientKey
      : '';
  }

  @Post()
  @StoryWork()
  @HttpCode(202)
  async start(
    @Req() request: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<unknown> {
    const play = this.play();
    const actor = { userId: request.user.id };
    served(
      await this.operations.traceOperation('story.start', () =>
        play.commands.start(actor, body),
      ),
    );
    // Admitted and replayed alike answer with the start's state (SP-18).
    return play.reading.readStart(actor, this.clientKeyOf(body));
  }

  /** The maximum a start would draw, before the first click (SP-200). */
  @Get('start-offer')
  startOffer(@Query('mode') mode: unknown): unknown {
    return served(this.play().reading.readStartOffer(mode));
  }

  @Get('starts/:clientKey')
  async readStart(
    @Req() request: AuthenticatedRequest,
    @Param('clientKey') clientKey: string,
  ): Promise<unknown> {
    return this.play().reading.readStart(
      { userId: request.user.id },
      clientKey,
    );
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
      await this.operations.traceOperation('story.choose', () =>
        play.commands.choose(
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
      await this.operations.traceOperation('story.retry', () =>
        play.commands.retry(
          { userId: request.user.id },
          { ...input, storyId, attemptId },
        ),
      ),
    );
  }

  @Post(':storyId/passages/:number/illustration')
  @StoryWork()
  @HttpCode(202)
  async requestIllustration(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] })
    passage: number,
    @Body() body: unknown,
  ): Promise<unknown> {
    const input = typeof body === 'object' && body !== null ? body : {};
    return served(
      await this.play().illustrations.request(
        { userId: request.user.id },
        { ...input, storyId, passage },
      ),
    );
  }

  @Get()
  async list(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: cursorQuery, pipes: [VALIDATE] }) query: CursorQuery,
  ): Promise<unknown> {
    return served(
      await this.play().reading.listStories(
        { userId: request.user.id },
        query.cursor,
      ),
    );
  }

  @Get(':storyId')
  async read(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
  ): Promise<unknown> {
    return served(
      await this.play().reading.readStory({ userId: request.user.id }, storyId),
    );
  }

  @Get(':storyId/passages')
  async passages(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Query({ schema: cursorQuery, pipes: [VALIDATE] }) query: CursorQuery,
  ): Promise<unknown> {
    return served(
      await this.play().reading.listPassages(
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
      await this.play().reading.readPassage(
        { userId: request.user.id },
        storyId,
        number,
      ),
    );
  }
}

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { StoryWork } from '../../http/rate-limit.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import {
  cursorQuery,
  numberParam,
  served,
  type CursorQuery,
} from './story-play.http.js';
import { STORY_PLAY } from './story-play.providers.js';

/** A start that was admitted has a valid body, so its key is a string. */
function clientKeyOf(body: unknown): string {
  return typeof body === 'object' &&
    body !== null &&
    'clientKey' in body &&
    typeof body.clientKey === 'string'
    ? body.clientKey
    : '';
}

/** Every route authenticates, calls one Story Play method and maps its refusal (API-31 to API-34). */
@Controller('stories')
@UseGuards(OwnerTagGuard)
export class StoryPlayController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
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
    const actor = { userId: request.user.id };
    served(await traceOperation('story.start', () => play.start(actor, body)));
    // Admitted and replayed alike answer with the start's state (SP-18).
    return play.readStart(actor, clientKeyOf(body));
  }

  /** The maximum a start would draw, before the first click (SP-200). */
  @Get('start-offer')
  async startOffer(
    @Req() request: AuthenticatedRequest,
    @Query('mode') mode: unknown,
  ): Promise<unknown> {
    return served(
      await this.play().readStartOffer({ userId: request.user.id }, mode),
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
      await this.play().requestIllustration(
        { userId: request.user.id },
        { ...input, storyId, passage },
      ),
    );
  }

  /** The stored image of a shown illustration (SP-215); never cached, never sniffed (API-76). */
  @Get(':storyId/passages/:number/illustration')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async illustration(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] }) number: number,
  ): Promise<StreamableFile> {
    const image = served(
      await this.play().readIllustration(
        { userId: request.user.id },
        { storyId, passage: number },
      ),
    );
    return new StreamableFile(image.bytes, { type: image.contentType });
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
}

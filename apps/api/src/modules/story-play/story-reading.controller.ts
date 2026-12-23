import {
  passagePageSchema,
  passageSchema,
  storyPageSchema,
  storyViewSchema,
} from '@offscreen/story-play/schemas';
import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { StoryPlay } from '@offscreen/story-play';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import {
  DescribeRoute,
  type AnswerOf,
} from '../../openapi/route-description.mapper.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';
import { served } from './refusal.mapper.js';
import {
  cursorQuery,
  numberParam,
  type CursorQuery,
} from './story-play.schema.js';
import { STORY_PLAY } from './story-play.providers.js';

/** A user's stories and their passages, as they stand now (API-31, API-34). */
@ApiTags('Stories')
@Controller('stories')
@RequireOwnerTag()
export class StoryReadingController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
  ) {}

  private reading(): StoryPlay['reading'] {
    if (this.storyPlay === undefined) {
      throw new RefusalError('unavailable');
    }
    return this.storyPlay.reading;
  }

  @Get()
  @DescribeRoute({
    summary: "Lists the user's stories",
    answer: storyPageSchema,
    refuses: ['invalid_input'],
  })
  async list(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: cursorQuery, pipes: [VALIDATE] }) query: CursorQuery,
  ): Promise<AnswerOf<typeof storyPageSchema>> {
    return served(
      await this.reading().listStories(
        { userId: request.user.id },
        query.cursor,
      ),
    );
  }

  @Get(':storyId')
  @DescribeRoute({
    summary: 'Reads a story as it stands now',
    details:
      'The latest passage, the step being written and what the next one would cost.',
    answer: storyViewSchema,
    refuses: ['not_found', 'content_busy'],
  })
  async read(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
  ): Promise<AnswerOf<typeof storyViewSchema>> {
    return served(
      await this.reading().readStory({ userId: request.user.id }, storyId),
    );
  }

  @Get(':storyId/passages')
  @DescribeRoute({
    summary: 'Lists the passages of a story, latest first',
    answer: passagePageSchema,
    refuses: ['invalid_input', 'not_found', 'content_busy'],
  })
  async passages(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Query({ schema: cursorQuery, pipes: [VALIDATE] }) query: CursorQuery,
  ): Promise<AnswerOf<typeof passagePageSchema>> {
    return served(
      await this.reading().listPassages(
        { userId: request.user.id },
        storyId,
        query.before,
      ),
    );
  }

  @Get(':storyId/passages/:number')
  @DescribeRoute({
    summary: 'Reads one passage',
    answer: passageSchema,
    refuses: ['not_found', 'content_busy'],
  })
  async passage(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] }) number: number,
  ): Promise<AnswerOf<typeof passageSchema>> {
    return served(
      await this.reading().readPassage(
        { userId: request.user.id },
        storyId,
        number,
      ),
    );
  }
}

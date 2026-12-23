import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import { z } from 'zod';
import { RefusalError } from '../../http/problems/refusal.errors.js';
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

const libraryQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  versionId: z.uuid().optional(),
});
type LibraryQuery = z.infer<typeof libraryQuery>;

const documentAt = z
  .object({ storyId: uuidParam, number: numberParam, documentId: uuidParam })
  .transform(({ number, ...rest }) => ({ ...rest, passage: number }));
type DocumentAt = z.output<typeof documentAt>;
const LOCATOR = { schema: documentAt, pipes: [VALIDATE] };

/** A passage's library: the documents as they stood at that passage (API-33). */
@Controller('stories')
@UseGuards(OwnerTagGuard)
export class StoryLibraryController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
  ) {}

  private play(): StoryPlay {
    if (this.storyPlay === undefined) {
      throw new RefusalError('unavailable');
    }
    return this.storyPlay;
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
      await this.play().library.listForParticipant(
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
    @Param(LOCATOR) at: DocumentAt,
    @Query({ schema: libraryQuery, pipes: [VALIDATE] }) query: LibraryQuery,
  ): Promise<unknown> {
    return served(
      await this.play().library.readForParticipant(
        { userId: request.user.id },
        {
          ...at,
          ...(query.versionId !== undefined && { versionId: query.versionId }),
        },
      ),
    );
  }

  @Get(':storyId/passages/:number/library/:documentId/history')
  async libraryHistory(
    @Req() request: AuthenticatedRequest,
    @Param(LOCATOR) at: DocumentAt,
  ): Promise<unknown> {
    return served(
      await this.play().library.readHistory({ userId: request.user.id }, at),
    );
  }
}

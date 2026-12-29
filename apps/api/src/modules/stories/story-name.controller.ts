import { Body, Controller, Inject, Param, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Database } from '@offscreen/db';
import type { StoryServices } from '@offscreen/stories';
import {
  renamedStorySchema,
  renameStorySchema,
} from '@offscreen/stories/schemas';
import type { z } from 'zod';
import { DATABASE } from '../../host/host.providers.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import {
  DescribeRoute,
  type AnswerOf,
} from '../../openapi/route-description.mapper.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';

export const STORY_NAMING = Symbol('STORY_NAMING');

const REFUSALS = {
  'not-available': 'not_found',
  'stale-title': 'out_of_date',
  'invalid-input': 'invalid_request',
} as const;

/** The name of a story, which Stories owns (API-118). */
@ApiTags('Stories')
@Controller('stories')
@RequireOwnerTag()
export class StoryNameController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STORY_NAMING) private readonly naming: StoryServices['naming'],
  ) {}

  @Put(':storyId/name')
  @DescribeRoute({
    summary: 'Renames a story',
    details:
      'Send as `replaces` the name that was shown. The same request sent again succeeds, so a lost answer is safe to repeat.',
    answer: renamedStorySchema,
    refuses: ['not_found', 'out_of_date', 'outcome_unknown'],
  })
  async rename(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Body({ schema: renameStorySchema, pipes: [VALIDATE] })
    body: z.infer<typeof renameStorySchema>,
  ): Promise<AnswerOf<typeof renamedStorySchema>> {
    const result = await this.naming.rename(
      this.database.db,
      { userId: request.user.id },
      { storyId, title: body.name, replaces: body.replaces },
    );
    if (result.kind !== 'renamed') {
      throw new RefusalError(REFUSALS[result.kind]);
    }
    return { name: result.title };
  }
}

import {
  inspectionStepsSchema,
  publishedChangesSchema,
} from '@offscreen/story-play/schemas';
import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';
import { served } from '../story-play/refusal.mapper.js';
import { numberParam } from '../story-play/story-play.schema.js';
import { DEV_INSPECTION } from './dev-stories.providers.js';
import type { DevInspection } from '../story-play/story-play.providers.js';
import { ApiTags } from '@nestjs/swagger';
import { DescribeRoute } from '../../openapi/route-description.mapper.js';

const changesQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
});
type ChangesQuery = z.infer<typeof changesQuery>;

const capabilitiesSchema = z.strictObject({ inspect: z.boolean() });

const PRIVATE_NO_STORE = 'private, no-store';

/** Development inspection: every denial is the one `not_found` (SP-140 to SP-143). */
@ApiTags('Local inspection')
@Controller('dev')
@RequireOwnerTag()
export class DevInspectionController {
  constructor(@Inject(DEV_INSPECTION) private readonly dev: DevInspection) {}

  /** What the allowlist offers this user; it says nothing about any story. */
  @Get('capabilities')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  @DescribeRoute({
    summary: 'Reads whether this user may inspect stories',
    answer: capabilitiesSchema,
    refuses: [],
  })
  capabilities(@Req() request: AuthenticatedRequest) {
    return { inspect: this.dev.inspectors.includes(request.user.id) };
  }

  @Get('stories/:storyId/steps')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  @DescribeRoute({
    summary: 'Lists every step of a story with its model calls',
    answer: inspectionStepsSchema,
    refuses: ['not_found', 'content_busy'],
  })
  async steps(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
  ) {
    return served(
      await this.dev.inspection.listSteps({ userId: request.user.id }, storyId),
    );
  }

  /** The documents one passage's publication changed (SP-147). */
  @Get('stories/:storyId/passages/:number/changes')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  @DescribeRoute({
    summary: 'Lists the documents a passage changed',
    answer: publishedChangesSchema,
    refuses: ['not_found'],
  })
  async changes(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] }) number: number,
    @Query({ schema: changesQuery, pipes: [VALIDATE] }) query: ChangesQuery,
  ) {
    return served(
      await this.dev.inspection.listChanges(
        { userId: request.user.id },
        storyId,
        number,
        query.cursor,
      ),
    );
  }
}

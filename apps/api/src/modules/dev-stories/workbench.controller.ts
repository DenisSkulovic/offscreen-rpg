import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  attemptEventsQuerySchema,
  attemptExpenseQuerySchema,
  publicationChangesQuerySchema,
  workbenchQuerySchema,
  type AttemptEventsQuery,
  type AttemptExpenseQuery,
  type PublicationChangesQuery,
  type WorkbenchQuery,
} from '@offscreen/story-play/schemas';
import { DATABASE } from '../../database-token.js';
import { omit } from '../../http/omit.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import {
  concealed,
  PRIVATE_NO_STORE,
  requestCorrelation,
} from './dev-stories-http.js';
import {
  DEV_OPERATIONS,
  DEV_STORY_DEPENDENCIES,
  type DevOperations,
  type DevStoryDependencies,
} from './dev-stories.providers.js';

@Controller('dev/stories')
@UseGuards(AuthGuard, OwnerTagGuard)
export class WorkbenchController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(DEV_STORY_DEPENDENCIES)
    private readonly dependencies: DevStoryDependencies,
    @Inject(DEV_OPERATIONS) private readonly operations: DevOperations,
  ) {}

  @Get(':storyId/workbench')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  async workbench(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Query({ schema: workbenchQuerySchema, pipes: [VALIDATE] })
    query: WorkbenchQuery,
  ) {
    const result = await concealed(() =>
      this.operations.readWorkbench(
        this.database.db,
        this.dependencies.inspection,
        { userId: request.user.id },
        {
          storyId,
          attemptId: query.attempt,
          requestCorrelation: requestCorrelation(),
        },
      ),
    );
    if (result.kind !== 'ok') {
      throw new RefusalError('not_available');
    }
    return result.workbench;
  }

  @Get(':storyId/attempts/:attemptId/events')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  async attemptEvents(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('attemptId', { schema: uuidParam, pipes: [VALIDATE] })
    attemptId: string,
    @Query({ schema: attemptEventsQuerySchema, pipes: [VALIDATE] })
    query: AttemptEventsQuery,
  ) {
    const result = await concealed(() =>
      this.operations.listAttemptEvents(
        this.database.db,
        this.dependencies.inspection,
        { userId: request.user.id },
        {
          storyId,
          attemptId,
          after: query.after,
          requestCorrelation: requestCorrelation(),
        },
      ),
    );
    if (result.kind === 'invalid-cursor') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') {
      throw new RefusalError('not_available');
    }
    return omit(result, 'kind');
  }

  @Get(':storyId/publications/:publicationId/changes')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  async publicationChanges(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('publicationId', { schema: uuidParam, pipes: [VALIDATE] })
    publicationId: string,
    @Query({ schema: publicationChangesQuerySchema, pipes: [VALIDATE] })
    query: PublicationChangesQuery,
  ) {
    const result = await concealed(() =>
      this.operations.readPublicationChanges(
        this.database.db,
        this.dependencies.inspection,
        { userId: request.user.id },
        {
          storyId,
          publicationId,
          after: query.after,
          requestCorrelation: requestCorrelation(),
        },
      ),
    );
    if (result.kind === 'invalid-cursor') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind === 'not-found') {
      throw new RefusalError('not_available');
    }
    return result.page;
  }

  @Get(':storyId/attempts/:attemptId/usage')
  @Header('Cache-Control', PRIVATE_NO_STORE)
  async attemptUsage(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('attemptId', { schema: uuidParam, pipes: [VALIDATE] })
    attemptId: string,
    @Query({ schema: attemptExpenseQuerySchema, pipes: [VALIDATE] })
    query: AttemptExpenseQuery,
  ) {
    const result = await concealed(() =>
      this.operations.readAttemptExpense(
        this.database.db,
        this.dependencies.inspection,
        { userId: request.user.id },
        {
          storyId,
          attemptId,
          after: query.after,
          requestCorrelation: requestCorrelation(),
        },
      ),
    );
    if (result.kind === 'invalid-cursor') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind === 'not-found') {
      throw new RefusalError('not_available');
    }
    return result.page;
  }
}

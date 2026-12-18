import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { StoryWork } from '../../http/rate-limit.js';
import type { Database } from '@offscreen/db';
import type { CommandResult } from '@offscreen/story-play/commands';
import {
  decisionRequestSchema,
  launchRequestSchema,
  openingStartRequestSchema,
  retryRequestSchema,
  type DecisionRequest,
  type LaunchRequest,
  type OpeningStartRequest,
  type RetryRequest,
} from '@offscreen/story-play/schemas';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { DATABASE } from '../../database-token.js';
import { composerRefusal, RefusalError } from '../../http/refusal-codes.js';
import {
  uuidParam,
  VALIDATE,
  VALIDATE_SEMANTIC,
} from '../../http/validation.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import { CommandDependencies } from './command-dependencies.js';
import {
  STORY_OPERATIONS,
  type StoryOperations,
} from './story-play.providers.js';

const isAcknowledged = <T extends { status: string }>(
  result: T,
): result is Extract<T, { status: 'admitted' | 'replayed' }> =>
  result.status === 'admitted' || result.status === 'replayed';

/** The acknowledged result, or the refusal the filter renders. */
function acknowledged<T extends { status: string; code?: string }>(
  result: T,
): Extract<T, { status: 'admitted' | 'replayed' }> {
  if (result.status === 'commitUnknown') {
    throw new RefusalError('outcome_unknown');
  }
  if (result.status === 'refused') {
    throw composerRefusal(result.code ?? '');
  }
  if (isAcknowledged(result)) {
    return result;
  }
  throw new RefusalError('outcome_unknown');
}

/** Paid commands: one composer call, then at most one start of the admitted attempt. */
@Controller('stories')
@UseGuards(OwnerTagGuard)
export class CommandsController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STORY_OPERATIONS) private readonly operations: StoryOperations,
    private readonly commands: CommandDependencies,
  ) {}

  @Put('launches/:launchId')
  @StoryWork()
  @HttpCode(202)
  async launch(
    @Req() request: AuthenticatedRequest,
    @Param('launchId', { schema: uuidParam, pipes: [VALIDATE] })
    launchId: string,
    @Body({ schema: launchRequestSchema, pipes: [VALIDATE_SEMANTIC] })
    body: LaunchRequest,
  ) {
    const { deps, start } = this.commands.requireConfigured();
    const receipt = acknowledged(
      await traceOperation('story.launch', () =>
        this.operations.launchStory(
          this.database.db,
          deps,
          { userId: request.user.id },
          { ...body, launchId },
        ),
      ),
    );
    await start(receipt);
    const { storyId } = receipt;
    return {
      launchId,
      storyId,
      statusUrl: `/api/stories/launches/${launchId}`,
    };
  }

  @Put(':storyId/decisions/:operationId')
  @StoryWork()
  @HttpCode(202)
  decision(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('operationId', { schema: uuidParam, pipes: [VALIDATE] })
    operationId: string,
    @Body({ schema: decisionRequestSchema, pipes: [VALIDATE] })
    body: DecisionRequest,
  ) {
    const { deps, start } = this.commands.requireConfigured();
    return this.admitted(
      operationId,
      traceOperation('story.admit_decision', () =>
        this.operations.admitDecision(
          this.database.db,
          deps,
          { userId: request.user.id },
          { ...body, storyId, operationId },
        ),
      ),
      start,
    );
  }

  @Put(':storyId/opening-start/:operationId')
  @StoryWork()
  @HttpCode(202)
  openingStart(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('operationId', { schema: uuidParam, pipes: [VALIDATE] })
    operationId: string,
    @Body({ schema: openingStartRequestSchema, pipes: [VALIDATE] })
    body: OpeningStartRequest,
  ) {
    const { deps, start } = this.commands.requireConfigured();
    return this.admitted(
      operationId,
      traceOperation('story.admit_opening_start', () =>
        this.operations.admitOpeningStart(
          this.database.db,
          deps,
          { userId: request.user.id },
          { ...body, storyId, operationId },
        ),
      ),
      start,
    );
  }

  @Put(':storyId/retries/:operationId')
  @StoryWork()
  @HttpCode(202)
  retry(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('operationId', { schema: uuidParam, pipes: [VALIDATE] })
    operationId: string,
    @Body({ schema: retryRequestSchema, pipes: [VALIDATE] })
    body: RetryRequest,
  ) {
    const { deps, start } = this.commands.requireConfigured();
    return this.admitted(
      operationId,
      traceOperation('story.admit_retry', () =>
        this.operations.admitRetry(
          this.database.db,
          deps,
          { userId: request.user.id },
          { ...body, storyId, operationId },
        ),
      ),
      start,
    );
  }

  private async admitted(
    operationId: string,
    command: Promise<CommandResult>,
    start: (receipt: CommandResult) => Promise<void>,
  ) {
    const receipt = acknowledged(await command);
    await start(receipt);
    const { admissionId, attemptId } = receipt;
    return { operationId, admissionId, attemptId };
  }
}

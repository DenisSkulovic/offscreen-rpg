import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  commandQuoteSchema,
  type CommandQuoteRequest,
} from '@offscreen/story-play/schemas';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { DATABASE } from '../../database-token.js';
import { omit } from '../../http/omit.js';
import { composerRefusal } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports -- Nest DI metadata
import { CommandDependencies } from './command-dependencies.js';
import {
  STORY_OPERATIONS,
  type StoryOperations,
} from './story-play.providers.js';

/** A quote reserves and writes nothing. */
@Controller('stories')
@UseGuards(AuthGuard, OwnerTagGuard)
export class QuotesController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STORY_OPERATIONS) private readonly operations: StoryOperations,
    private readonly commands: CommandDependencies,
  ) {}

  @Post('launch-quotes')
  @HttpCode(200)
  async launch(
    @Req() request: AuthenticatedRequest,
    // The composer parses the selection: it owns the 422 codes.
    @Body() selection: unknown,
  ): Promise<object> {
    const { deps } = this.commands.requireConfigured();
    const result = await traceOperation('story.quote_launch', () =>
      this.operations.quoteLaunch(
        this.database.db,
        deps,
        { userId: request.user.id },
        selection,
      ),
    );
    if (result.status === 'refused') {
      throw composerRefusal(result.code);
    }
    return omit(result, 'status');
  }

  @Post(':storyId/quotes')
  @HttpCode(200)
  async command(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Body({ schema: commandQuoteSchema, pipes: [VALIDATE] })
    body: CommandQuoteRequest,
  ): Promise<object> {
    const { deps } = this.commands.requireConfigured();
    const result = await traceOperation('story.quote_command', () =>
      this.operations.quoteCommand(
        this.database.db,
        deps,
        { userId: request.user.id },
        storyId,
        body,
      ),
    );
    if (result.status === 'refused') {
      throw composerRefusal(result.code);
    }
    return omit(result, 'status');
  }
}

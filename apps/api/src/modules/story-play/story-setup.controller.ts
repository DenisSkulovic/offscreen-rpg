import {
  changedPromptSchema,
  chosenOptionSchema,
  keptSetupSchema,
  storyPromptsSchema,
} from '@offscreen/story-play/schemas';
import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { StoryPlay } from '@offscreen/story-play';
import { StoryWork } from '../../http/limits/rate-limit.guard.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import {
  DescribeRoute,
  type AnswerOf,
} from '../../openapi/route-description.mapper.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';
import { requireStoryPlay, served } from './refusal.mapper.js';
import {
  keepBody,
  numberParam,
  paidSetupBody,
  promptBody,
  type KeepBody,
  type PaidSetupBody,
  type PromptBody,
} from './story-play.schema.js';
import { STORY_PLAY } from './story-play.providers.js';

/** What a participant does and reads before the story begins (API-114, API-116). */
@ApiTags('Stories')
@Controller('stories')
@RequireOwnerTag()
export class StorySetupController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
    private readonly operations: OperationTraceClient,
  ) {}

  private play(): StoryPlay {
    return requireStoryPlay(this.storyPlay);
  }

  /** The identifier is that of the latest setup step, so that a repeat finds what followed it. */
  @Post(':storyId/steps/:stepId/setup')
  @StoryWork()
  @DescribeRoute({
    summary: 'Asks for another setup of a story that has not begun',
    details:
      'Name the latest setup step and send `revision` and `maximum` as the story view showed them. Repeating it returns the same step.',
    status: 202,
    answer: chosenOptionSchema,
    refuses: [
      'not_found',
      'out_of_date',
      'being_written',
      'mode_unavailable',
      'maximum_changed',
      'allowance_used_up',
      'writing_unavailable',
      'writing_paused',
      'outcome_unknown',
    ],
  })
  async anotherSetup(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('stepId', { schema: uuidParam, pipes: [VALIDATE] }) stepId: string,
    @Body({ schema: paidSetupBody, pipes: [VALIDATE] }) body: PaidSetupBody,
  ): Promise<AnswerOf<typeof chosenOptionSchema>> {
    const play = this.play();
    return served(
      await this.operations.traceOperation('story.setup', () =>
        play.commands.requestSetup(
          { userId: request.user.id },
          { ...body, storyId, stepId },
        ),
      ),
    );
  }

  @Post(':storyId/prompt')
  @StoryWork()
  @DescribeRoute({
    summary: 'Changes the Story Prompt of a story that has not begun',
    details:
      'Send the `revision` that was seen. It starts nothing and costs nothing.',
    status: 200,
    answer: changedPromptSchema,
    refuses: ['not_found', 'out_of_date', 'being_written', 'outcome_unknown'],
  })
  async changePrompt(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Body({ schema: promptBody, pipes: [VALIDATE] }) body: PromptBody,
  ): Promise<AnswerOf<typeof changedPromptSchema>> {
    return served(
      await this.play().commands.changePrompt(
        { userId: request.user.id },
        { ...body, storyId },
      ),
    );
  }

  @Post(':storyId/setups/:setup/keep')
  @StoryWork()
  @DescribeRoute({
    summary: 'Keeps the current setup for a changed Story Prompt',
    details:
      'Send the `revision` of the prompt that it is kept for. It starts nothing and costs nothing.',
    status: 200,
    answer: keptSetupSchema,
    refuses: [
      'not_found',
      'out_of_date',
      'being_written',
      'setup_too_large',
      'outcome_unknown',
    ],
  })
  async keepSetup(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('setup', { schema: numberParam, pipes: [VALIDATE] }) setup: number,
    @Body({ schema: keepBody, pipes: [VALIDATE] }) body: KeepBody,
  ): Promise<AnswerOf<typeof keptSetupSchema>> {
    return served(
      await this.play().commands.keepSetup(
        { userId: request.user.id },
        { ...body, storyId, setup },
      ),
    );
  }

  @Post(':storyId/setups/:setup/first-passage')
  @StoryWork()
  @DescribeRoute({
    summary: 'Asks for the first passage, so that the story begins',
    details:
      'Name the current setup and send `revision` and `maximum` as the story view showed them. Repeating it returns the same step.',
    status: 202,
    answer: chosenOptionSchema,
    refuses: [
      'not_found',
      'out_of_date',
      'being_written',
      'decision_open',
      'mode_unavailable',
      'maximum_changed',
      'allowance_used_up',
      'writing_unavailable',
      'writing_paused',
      'outcome_unknown',
    ],
  })
  async beginStory(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('setup', { schema: numberParam, pipes: [VALIDATE] }) setup: number,
    @Body({ schema: paidSetupBody, pipes: [VALIDATE] }) body: PaidSetupBody,
  ): Promise<AnswerOf<typeof chosenOptionSchema>> {
    const play = this.play();
    return served(
      await this.operations.traceOperation('story.begin', () =>
        play.commands.beginStory(
          { userId: request.user.id },
          { ...body, storyId, setup },
        ),
      ),
    );
  }

  @Get(':storyId/prompts')
  @DescribeRoute({
    summary: 'Reads the Story Prompts of a story that has not begun',
    details:
      'The current one with its revision and, while a decision is open, the one to go back to.',
    answer: storyPromptsSchema,
    refuses: ['not_found'],
  })
  async prompts(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
  ): Promise<AnswerOf<typeof storyPromptsSchema>> {
    return served(
      await this.play().reading.readPrompts(
        { userId: request.user.id },
        storyId,
      ),
    );
  }
}

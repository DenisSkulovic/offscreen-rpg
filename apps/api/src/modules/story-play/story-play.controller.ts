import {
  chosenOptionSchema,
  illustrationRequestedSchema,
  nextAttemptSchema,
  startInputSchema,
  startOfferSchema,
  startStateSchema,
  type StartInput,
} from '@offscreen/story-play/schemas';
import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import { StoryWork } from '../../http/limits/rate-limit.guard.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import { type AuthenticatedRequest } from '../auth/auth.guard.js';
import { RequireOwnerTag } from '../auth/owner-tag.guard.js';
import { requireStoryPlay, served } from './refusal.mapper.js';
import {
  choiceBody,
  clientKeyParam,
  numberParam,
  offerQuery,
  pictureBody,
  pictureParams,
  type ChoiceBody,
  type OfferQuery,
  type PictureBody,
  type PictureParams,
} from './story-play.schema.js';
import { STORY_PLAY } from './story-play.providers.js';
import { ApiTags } from '@nestjs/swagger';
import {
  DescribeRoute,
  type AnswerOf,
} from '../../openapi/route-description.mapper.js';

/** The commands that write a story, and what a start answers with. Every route calls one Story Play method and maps its refusal (API-31 to API-34). */
@ApiTags('Stories')
@Controller('stories')
@RequireOwnerTag()
export class StoryPlayController {
  constructor(
    @Inject(STORY_PLAY) private readonly storyPlay: StoryPlay | undefined,
    private readonly operations: OperationTraceClient,
  ) {}

  private play(): StoryPlay {
    return requireStoryPlay(this.storyPlay);
  }

  @Post()
  @StoryWork()
  @DescribeRoute({
    summary: 'Starts a story',
    details:
      'The same `clientKey` with the same request returns the same story, so a lost answer is safe to repeat.',
    status: 202,
    answer: startStateSchema,
    refuses: [
      'profile_unavailable',
      'start_conflict',
      'not_found',
      'mode_unavailable',
      'inspection_unavailable',
      'allowance_used_up',
      'steps_running',
      'writing_unavailable',
      'writing_paused',
      'outcome_unknown',
    ],
  })
  async start(
    @Req() request: AuthenticatedRequest,
    @Body({ schema: startInputSchema, pipes: [VALIDATE] }) body: StartInput,
  ): Promise<AnswerOf<typeof startStateSchema>> {
    const play = this.play();
    const actor = { userId: request.user.id };
    served(
      await this.operations.traceOperation('story.start', () =>
        play.commands.start(actor, body),
      ),
    );
    // Admitted and replayed alike answer with the start's state (SP-18).
    return play.reading.readStart(actor, body.clientKey);
  }

  /** Whether a start in the mode is offered, before the first click (SP-200). */
  @Get('start-offer')
  @DescribeRoute({
    summary: 'Reads whether a start in a mode is offered',
    answer: startOfferSchema,
    refuses: [
      'mode_unavailable',
      'allowance_used_up',
      'steps_running',
      'writing_unavailable',
      'writing_paused',
    ],
  })
  async startOffer(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: offerQuery, pipes: [VALIDATE] }) query: OfferQuery,
  ): Promise<AnswerOf<typeof startOfferSchema>> {
    return served(
      await this.play().reading.readStartOffer(
        { userId: request.user.id },
        query.mode,
      ),
    );
  }

  @Get('starts/:clientKey')
  @DescribeRoute({
    summary: 'Reads how far a start has come',
    details: 'An unknown key answers `200` with the state `not_found`.',
    answer: startStateSchema,
    refuses: [],
  })
  async readStart(
    @Req() request: AuthenticatedRequest,
    @Param('clientKey', { schema: clientKeyParam, pipes: [VALIDATE] })
    clientKey: string,
  ): Promise<AnswerOf<typeof startStateSchema>> {
    return this.play().reading.readStart(
      { userId: request.user.id },
      clientKey,
    );
  }

  @Post(':storyId/passages/:number/choice')
  @StoryWork()
  @DescribeRoute({
    summary: 'Chooses an option of the latest passage',
    details: 'Repeating the same choice returns the same step.',
    status: 202,
    answer: chosenOptionSchema,
    refuses: [
      'not_found',
      'out_of_date',
      'not_offered',
      'already_chosen',
      'mode_unavailable',
      'allowance_used_up',
      'steps_running',
      'writing_unavailable',
      'writing_paused',
      'outcome_unknown',
    ],
  })
  async choose(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] })
    passage: number,
    @Body({ schema: choiceBody, pipes: [VALIDATE] }) body: ChoiceBody,
  ): Promise<AnswerOf<typeof chosenOptionSchema>> {
    const play = this.play();
    return served(
      await this.operations.traceOperation('story.choose', () =>
        play.commands.choose(
          { userId: request.user.id },
          { ...body, storyId, passage },
        ),
      ),
    );
  }

  @Post(':storyId/attempts/:attemptId/retry')
  @StoryWork()
  @DescribeRoute({
    summary: 'Retries a failed writing attempt',
    details:
      'Repeating the retry of the same attempt returns the same new attempt.',
    status: 202,
    answer: nextAttemptSchema,
    refuses: [
      'not_found',
      'out_of_date',
      'not_retryable',
      'mode_unavailable',
      'allowance_used_up',
      'steps_running',
      'writing_unavailable',
      'writing_paused',
      'outcome_unknown',
    ],
  })
  async retry(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('attemptId', { schema: uuidParam, pipes: [VALIDATE] })
    attemptId: string,
  ): Promise<AnswerOf<typeof nextAttemptSchema>> {
    const play = this.play();
    return served(
      await this.operations.traceOperation('story.retry', () =>
        play.commands.retry(
          { userId: request.user.id },
          { storyId, attemptId },
        ),
      ),
    );
  }

  @Post(':storyId/passages/:number/illustration')
  @StoryWork()
  @DescribeRoute({
    summary: 'Asks for an illustration of a passage',
    status: 202,
    answer: illustrationRequestedSchema,
    refuses: [
      'not_found',
      'allowance_used_up',
      'pictures_running',
      'writing_unavailable',
      'writing_paused',
      'outcome_unknown',
    ],
  })
  async requestIllustration(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('number', { schema: numberParam, pipes: [VALIDATE] })
    passage: number,
  ): Promise<AnswerOf<typeof illustrationRequestedSchema>> {
    const play = this.play();
    return served(
      await this.operations.traceOperation('story.illustrate', () =>
        play.illustrations.request(
          { userId: request.user.id },
          { storyId, passage },
        ),
      ),
    );
  }

  /** API-120, API-121: one of the pictures that a passage offers. */
  @Post(':storyId/passages/:number/illustrations/:offer')
  @StoryWork()
  @DescribeRoute({
    summary: 'Asks for one of the pictures that a passage offers',
    status: 202,
    answer: illustrationRequestedSchema,
    refuses: [
      'not_found',
      'out_of_date',
      'allowance_used_up',
      'pictures_running',
      'writing_unavailable',
      'writing_paused',
      'outcome_unknown',
    ],
  })
  async requestPicture(
    @Req() request: AuthenticatedRequest,
    @Param({ schema: pictureParams, pipes: [VALIDATE] })
    { storyId, number: passage, offer }: PictureParams,
    @Body({ schema: pictureBody, pipes: [VALIDATE] }) body: PictureBody,
  ): Promise<AnswerOf<typeof illustrationRequestedSchema>> {
    const play = this.play();
    return served(
      await this.operations.traceOperation('story.illustrate', () =>
        play.illustrations.requestOffered(
          { userId: request.user.id },
          { ...body, storyId, passage, offer },
        ),
      ),
    );
  }
}

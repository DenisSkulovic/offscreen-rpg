import { createStoryServices } from '@offscreen/stories';
import { createStorytellerServices } from '@offscreen/storyteller';
import {
  createModelExecutionServices,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import { AttemptAdmissionService } from './admitting-an-attempt/attempt-admission.service.js';
import { AttemptLaunchService } from './admitting-an-attempt/attempt-launch.service.js';
import { AttemptRepository } from './admitting-an-attempt/attempt.repository.js';
import { ChoiceRepository } from './choosing-an-option/choice.repository.js';
import { ChooseOptionService } from './choosing-an-option/choose-option.service.js';
import { ContinuationStepService } from './choosing-an-option/continuation-step.service.js';
import { NextAttemptService } from './retrying-a-step/next-attempt.service.js';
import { RetriedAttemptRepository } from './retrying-a-step/retried-attempt.repository.js';
import { RetryStepService } from './retrying-a-step/retry-step.service.js';
import { SpendingService } from './spending/spending.service.js';
import { StartStoryService } from './starting-a-story/start-story.service.js';
import { OpeningStepRepository } from './starting-a-story/opening-step.repository.js';
import { OpeningStepService } from './starting-a-story/opening-step.service.js';
import { StoryCreationService } from './starting-a-story/story-creation.service.js';
import { StorySettingRepository } from './story-setting/story-setting.repository.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import { orientationOf } from './compose.js';
import type { PreviewSink } from './inspection/index.js';
import { ChangeNoticeService } from './progress/change-notice.service.js';
import { PassageRepository } from './publishing-a-passage/passage.repository.js';
import { ProposalDeliveryService } from './publishing-a-passage/proposal-delivery.service.js';
import { SealedAttemptService } from './publishing-a-passage/sealed-attempt.service.js';
import { PublishPassageService } from './publishing-a-passage/publish-passage.service.js';
import { AttemptOperationService } from './spending/attempt-operation.service.js';
import { StoryAccessService } from './story-access/story-access.service.js';
import { StoryAccessService as NewStoryAccessService } from './story/story-access.service.js';
import { AttemptPermissionService } from './writing-a-passage/attempt-permission.service.js';
import { AttemptReportService } from './writing-a-passage/attempt-report.service.js';
import { AttemptRunRepository } from './writing-a-passage/attempt-run.repository.js';
import { BeginAttemptService } from './writing-a-passage/begin-attempt.service.js';
import { FailAttemptService } from './writing-a-passage/fail-attempt.service.js';
import { ModelAnswerService } from './writing-a-passage/model-answer.service.js';
import { ModelStepService } from './writing-a-passage/model-step.service.js';
import { StorytellerTurnService } from './writing-a-passage/storyteller-turn.service.js';
import { TurnPreparationService } from './writing-a-passage/turn-preparation.service.js';
import { WritePassageService } from './writing-a-passage/write-passage.service.js';
import type { WriterModels } from './writing-a-passage/writer-model.rules.js';

const stories = createStoryServices();

export interface StoryPlayServices {
  readonly startStory: StartStoryService;
  readonly chooseOption: ChooseOptionService;
  readonly retryStep: RetryStepService;
  /** For requesting an illustration, until that is a service. */
  readonly spending: SpendingService;
  /** For erasing a story, until that is a service. */
  readonly attemptEnds: AttemptEndServices;
}

/** Creates the services that answer participants and connects them, once per process. */
export function createStoryPlayServices(
  config: StoryPlayConfig,
): StoryPlayServices {
  const spending = new SpendingService(
    config.db,
    config.usage,
    createModelExecutionServices({
      db: config.db,
      usage: config.usage,
      clock: config.clock,
      suppliers: config.suppliers,
    }),
    new NewStoryAccessService(config.db, stories.stories, stories.members),
  );
  const attempts = new AttemptAdmissionService(
    spending,
    new AttemptRepository(),
    {
      policy: config.policy,
      routes: config.routes,
      modes: config.modes,
      deployment: config.deployment,
    },
    config.clock,
  );
  const launcher = new AttemptLaunchService(
    (attemptId) => config.startAttempt(attemptId),
    new ChangeNoticeService((storyId) => config.notify(storyId)),
  );
  const access = new StoryAccessService(stories.stories, stories.members);
  const settings = new StorySettingRepository();
  const profiles = createStorytellerServices().pins;
  return {
    startStory: new StartStoryService(
      spending,
      new StoryCreationService(profiles, stories.creation),
      new OpeningStepService(
        access,
        settings,
        new OpeningStepRepository(),
        attempts,
      ),
      launcher,
    ),
    chooseOption: new ChooseOptionService(
      spending,
      access,
      new ContinuationStepService(
        new ChoiceRepository(),
        settings,
        attempts,
        stories.captures,
      ),
      launcher,
    ),
    retryStep: new RetryStepService(
      spending,
      access,
      new NextAttemptService(
        new RetriedAttemptRepository(),
        settings,
        attempts,
      ),
      launcher,
    ),
    spending,
    attemptEnds: createAttemptEndServices(config),
  };
}

type AttemptEndConfig = Pick<
  StoryPlayConfig,
  'db' | 'clock' | 'usage' | 'notify' | 'attemptEnded' | 'suppliers'
>;

/** What ends an attempt, whether its own run does or recovery or erasure. */
export interface AttemptEndServices {
  readonly operations: AttemptOperationService;
  readonly attempts: AttemptRunRepository;
  readonly reports: AttemptReportService;
  readonly publishPassage: PublishPassageService;
  readonly failAttempt: FailAttemptService;
  /** For recovery, until that is a service. */
  readonly modelExecution: ModelExecutionServices;
}

export function createAttemptEndServices(
  config: AttemptEndConfig,
): AttemptEndServices {
  const { db, usage, clock } = config;
  const modelExecution = createModelExecutionServices({
    db,
    usage,
    clock,
    suppliers: config.suppliers,
  });
  const operations = new AttemptOperationService(
    db,
    usage,
    modelExecution,
    stories.stories,
  );
  const attempts = new AttemptRunRepository(db, clock);
  const reports = new AttemptReportService(
    attempts,
    operations,
    config.attemptEnded,
  );
  const publishPassage = new PublishPassageService(
    operations,
    new SealedAttemptService(
      attempts,
      new StoryAccessService(stories.stories, stories.members),
      operations,
      new ProposalDeliveryService(new PassageRepository(clock), attempts),
    ),
    new ChangeNoticeService((storyId) => config.notify(storyId)),
    reports,
  );
  const failAttempt = new FailAttemptService(
    operations,
    attempts,
    reports,
    stories.stories,
  );
  return {
    operations,
    attempts,
    reports,
    publishPassage,
    failAttempt,
    modelExecution,
  };
}

export interface StoryPlayWorkerServices {
  readonly writePassage: WritePassageService;
  /** For recovery, until that is a service. */
  readonly attemptEnds: AttemptEndServices;
}

/** Creates the services of the Worker and connects them: only it has models to write passages with. */
export function createStoryPlayWorkerServices(
  config: StoryPlayConfig,
  models: WriterModels,
  preview?: PreviewSink,
): StoryPlayWorkerServices {
  const { db, clock, policy } = config;
  const attemptEnds = createAttemptEndServices(config);
  const { operations, attempts, publishPassage, failAttempt } = attemptEnds;
  const permission = new AttemptPermissionService(
    db,
    attempts,
    new StoryAccessService(stories.stories, stories.members),
  );
  const storyteller = new StorytellerTurnService(
    new TurnPreparationService(
      db,
      policy,
      orientationOf(config),
      createStorytellerServices().pins,
    ),
    permission,
    new ModelStepService(
      operations,
      models,
      permission,
      new ModelAnswerService(db, preview),
    ),
    clock,
  );
  const writePassage = new WritePassageService(
    new BeginAttemptService(db, operations, attempts, models),
    storyteller,
    publishPassage,
    failAttempt,
  );
  return { writePassage, attemptEnds };
}

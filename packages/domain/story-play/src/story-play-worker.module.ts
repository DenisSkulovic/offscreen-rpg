import { createToolCallRuns } from '@offscreen/agents/persistence';
import { createSkillService } from '@offscreen/agents/skills';
import {
  RECONCILIATION_BUDGET_MS,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import {
  createIllustrationJobConsumer,
  type IllustrationRecordsService,
} from '@offscreen/illustrations';
import {
  createImageJobServices,
  type ImageJobServices,
  createStoredImageServices,
  DISPOSAL_BUDGET_MS,
} from '@offscreen/image-jobs';
import { createLibraryTools } from '@offscreen/library/agent-tools';
import type { AttemptService } from './attempts/attempt.service.js';
import { IllustrationAnswerService } from './illustrations/illustration-answer.service.js';
import { IllustrationDescriptionService } from './illustrations/illustration-description.service.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import type { StoryHostClient } from './story/story-host.client.js';
import type { WriterModels } from './story/writer-model.types.js';
import { BriefingRepository } from './writing/briefing/briefing.repository.js';
import { BriefingService } from './writing/briefing/briefing.service.js';
import { PassageReadTool } from './writing/publication/passage-read.tool.js';
import { PassageSearchTool } from './writing/publication/passage-search.tool.js';
import { SubmitTool } from './writing/publication/submit.tool.js';
import { ToolCallService } from './writing/turn/tool-calls/tool-call.service.js';
import { FileTool } from './writing/turn/workspace/file.tool.js';
import { WorkspaceRepository } from './writing/turn/workspace/workspace.repository.js';
import { WorkspaceService } from './writing/turn/workspace/workspace.service.js';
import { PublicationRepository } from './writing/publication/publication.repository.js';
import { PublicationService } from './writing/publication/publication.service.js';
import { PublishedPassageRepository } from './writing/publication/published-passage.repository.js';
import { PublishedPassageService } from './writing/publication/published-passage.service.js';
import { SubmissionCheckService } from './writing/publication/submission-check.service.js';
import { RecoveryService } from './writing/recovery/recovery.service.js';
import type { UpkeepTask } from './writing/recovery/recovery.types.js';
import { ModelStepService } from './writing/turn/model-step/model-step.service.js';
import { WritePassageService } from './writing/write-passage.service.js';
import {
  createSharedServices,
  createAttemptServices,
  type SharedServices,
} from './story-play.module.js';

export type StoryPlayWorkerServices = ReturnType<
  typeof createStoryPlayWorkerServices
>;

/**
 * Creates the services of the Worker and connects them: only it has models, to write passages with
 * and, under settings of their own, to describe a scene with (SP-357).
 */
export function createStoryPlayWorkerServices(
  config: StoryPlayConfig,
  models: WriterModels,
  describers: WriterModels,
) {
  const shared = createSharedServices(config);
  const { host, attempts } = createAttemptServices(config, shared, []);
  const { workspace, submission, publication, passages } = createPublication(
    config,
    shared,
    attempts,
  );
  return {
    ...createWriting(config, shared, {
      attempts,
      publication,
      passages,
      submission,
      workspace,
      host,
      models,
    }),
    recovery: new RecoveryService(
      attempts,
      publication,
      host,
      createUpkeep(
        config,
        shared.modelExecution,
        shared.illustrationRecords,
        host,
      ),
      config.policy,
      config.clock,
    ),
    imageJobs: createImageJobs(config, shared, host, describers),
  };
}

/** The image job's steps, with what a story answers to them; absent where illustrations are not offered. */
function createImageJobs(
  { db, usage, clock, illustrations }: StoryPlayConfig,
  shared: SharedServices,
  host: StoryHostClient,
  describers: WriterModels,
): ImageJobServices | undefined {
  return (
    illustrations &&
    createImageJobServices({
      db,
      usage,
      clock,
      generators: illustrations.generators,
      storage: illustrations.storage,
      consumer: createIllustrationJobConsumer({
        db,
        clock,
        story: new IllustrationAnswerService(
          shared.access,
          shared.illustrationPassages,
          shared.texts,
          host,
        ),
        describer: new IllustrationDescriptionService(
          shared.library,
          shared.spending,
          describers,
          clock,
        ),
      }),
    })
  );
}

/** A step's files, the check of a submission over them and its publication. */
function createPublication(
  { db, clock }: StoryPlayConfig,
  {
    texts,
    turns,
    libraryReading,
    libraryChanges,
    access,
    illustrationOffers,
  }: SharedServices,
  attempts: AttemptService,
) {
  const records = new PublicationRepository(db);
  const workspace = new WorkspaceService(
    new WorkspaceRepository(db),
    turns,
    texts,
    access,
  );
  const submission = new SubmissionCheckService(
    texts,
    workspace,
    libraryReading,
    libraryChanges,
    access,
    illustrationOffers,
  );
  const passages = new PublishedPassageService(
    new PublishedPassageRepository(clock),
    texts,
    access,
    illustrationOffers,
  );
  const publication = new PublicationService(
    attempts,
    records,
    submission,
    libraryChanges,
    access,
    passages,
  );
  return { workspace, submission, publication, passages };
}

interface WritingParts {
  readonly attempts: AttemptService;
  readonly publication: PublicationService;
  readonly passages: PublishedPassageService;
  readonly submission: SubmissionCheckService;
  readonly workspace: WorkspaceService;
  readonly host: StoryHostClient;
  readonly models: WriterModels;
}

/** The parts of one attempt: its beginning and end, its model step and its tool calls. */
function createWriting(
  config: StoryPlayConfig,
  shared: SharedServices,
  writing: WritingParts,
) {
  const { attempts, publication, host, models } = writing;
  const { db } = config;
  const { access, library, texts } = shared;
  const toolCalls = createToolCalls(shared, config, writing);
  const modelStep = new ModelStepService(
    attempts,
    shared.spending,
    models,
    host,
    toolCalls,
  );
  const writePassage = new WritePassageService(
    attempts,
    new BriefingService(
      new BriefingRepository(db),
      texts,
      library,
      access,
      config.policy,
    ),
    toolCalls,
    modelStep,
    publication,
  );
  return { writePassage, modelStep, toolCalls };
}

/** The Storyteller's tools, in the order it is told of them. */
function createToolCalls(
  shared: SharedServices,
  { db, illustrations }: StoryPlayConfig,
  { attempts, passages, submission, workspace, host }: WritingParts,
) {
  const { access, content, libraryReading, texts, turns } = shared;
  const runs = createToolCallRuns({
    db,
    texts,
    scopes: {
      lock: async (tx, storyId) => {
        await access.lockStory(tx, storyId);
      },
      callRecorded: (storyId) => host.announceSilently(storyId),
    },
  });
  return new ToolCallService(
    [
      ...createLibraryTools(
        content.reading,
        content.search,
        libraryReading,
        access,
      ),
      new PassageReadTool(passages),
      new PassageSearchTool(passages),
      new FileTool(workspace, createSkillService(), db),
      new SubmitTool(submission, attempts, illustrations?.generators),
    ],
    runs,
    turns,
    attempts,
  );
}

/** SP-317: the other left work of a recovery pass, in the order it is started. */
function createUpkeep(
  config: StoryPlayConfig,
  { reconciliation }: ModelExecutionServices,
  records: IllustrationRecordsService,
  host: StoryHostClient,
): UpkeepTask[] {
  const { db, illustrations } = config;
  const correctCosts: UpkeepTask = ({ rows }, signal) =>
    reconciliation.reconcileCosts(
      { rows, budgetMs: RECONCILIATION_BUDGET_MS },
      signal,
    );
  if (illustrations === undefined) {
    return [correctCosts];
  }
  const { images } = createStoredImageServices({
    db,
    generators: illustrations.generators,
    storage: illustrations.storage,
  });
  return [
    // SP-221: a lost start is made good under the same id as at first.
    ({ rows }, signal) =>
      records.startPending({ rows, signal }, (job) =>
        host.startIllustration(job),
      ),
    // SP-218: disposed jobs' stored images and provider jobs are deleted.
    async ({ rows }, signal) => {
      await images.drain({ rows, budgetMs: DISPOSAL_BUDGET_MS }, signal);
    },
    correctCosts,
  ];
}

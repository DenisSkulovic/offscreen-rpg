import {
  createImageJobServices,
  type ImageJobServices,
  createStoredImageServices,
  DISPOSAL_BUDGET_MS,
  RECONCILIATION_BUDGET_MS,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import type { AttemptService } from './attempts/attempt.service.js';
import { IllustrationAnswerService } from './illustrations/illustration-answer.service.js';
import type { IllustrationService } from './illustrations/illustration.service.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import type { StoryHostClient } from './story/story-host.client.js';
import { BriefingRepository } from './writing/briefing/briefing.repository.js';
import { BriefingService } from './writing/briefing/briefing.service.js';
import { DocumentClassRepository } from './library/document-class.repository.js';
import { LibraryHistoryTool } from './library/library-history.tool.js';
import { LibraryListTool } from './library/library-list.tool.js';
import { StorytellerLibraryService } from './library/storyteller-library.service.js';
import { LibraryReadTool } from './library/library-read.tool.js';
import { LibrarySearchTool } from './library/library-search.tool.js';
import { PassageReadTool } from './writing/publication/passage-read.tool.js';
import { SubmitTool } from './writing/publication/submit.tool.js';
import { ToolCallRepository } from './writing/turn/tool-calls/tool-call.repository.js';
import { ToolCallService } from './writing/turn/tool-calls/tool-call.service.js';
import { FileTool } from './writing/turn/workspace/file.tool.js';
import { WorkspaceRepository } from './writing/turn/workspace/workspace.repository.js';
import { WorkspaceService } from './writing/turn/workspace/workspace.service.js';
import { LibraryCommitService } from './writing/publication/library-commit.service.js';
import { PublicationRepository } from './writing/publication/publication.repository.js';
import { PublicationService } from './writing/publication/publication.service.js';
import { SubmissionCheckService } from './writing/publication/submission-check.service.js';
import { RecoveryService } from './writing/recovery/recovery.service.js';
import type { UpkeepTask } from './writing/recovery/recovery.types.js';
import { ModelStepService } from './writing/turn/model-step/model-step.service.js';
import type { WriterModels } from './writing/turn/model-step/writer-model.types.js';
import { WritePassageService } from './writing/write-passage.service.js';
import {
  createSharedServices,
  createAttemptServices,
  type SharedServices,
} from './story-play.module.js';

export type StoryPlayWorkerServices = ReturnType<
  typeof createStoryPlayWorkerServices
>;

/** Creates the services of the Worker and connects them: only it has models to write passages with. */
export function createStoryPlayWorkerServices(
  config: StoryPlayConfig,
  models: WriterModels,
) {
  const { db, clock } = config;
  const shared = createSharedServices(config);
  const { host, attempts, illustrations } = createAttemptServices(
    config,
    shared,
    [],
  );
  const { workspace, submission, publication } = createPublication(
    config,
    shared,
    attempts,
  );
  /** The image job's steps; absent where illustrations are not offered. */
  const imageJobs: ImageJobServices | undefined =
    config.illustrations &&
    createImageJobServices({
      db,
      usage: config.usage,
      clock,
      generators: config.illustrations.generators,
      storage: config.illustrations.storage,
      consumer: new IllustrationAnswerService(
        shared.access,
        shared.illustrationRecords,
        shared.texts,
        host,
      ),
    });
  return {
    ...createWriting(config, shared, {
      attempts,
      publication,
      submission,
      workspace,
      host,
      models,
    }),
    recovery: new RecoveryService(
      attempts,
      publication,
      host,
      createUpkeep(config, shared.modelExecution, illustrations),
      config.policy,
      clock,
    ),
    imageJobs,
  };
}

/** A step's files, the check of a submission over them and its publication. */
function createPublication(
  { db, clock }: StoryPlayConfig,
  { texts, library, content, access }: SharedServices,
  attempts: AttemptService,
) {
  const records = new PublicationRepository(db, clock);
  const workspace = new WorkspaceService(
    new WorkspaceRepository(db),
    texts,
    access,
  );
  const classes = new DocumentClassRepository();
  const submission = new SubmissionCheckService(
    classes,
    texts,
    workspace,
    library,
    content.managed,
    access,
  );
  const publication = new PublicationService(
    attempts,
    records,
    texts,
    submission,
    new LibraryCommitService(submission, classes, content.managed),
    access,
  );
  return { workspace, submission, publication };
}

interface WritingParts {
  readonly attempts: AttemptService;
  readonly publication: PublicationService;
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
  const toolCalls = createToolCalls(shared, db, writing);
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
  { access, content, library, profiles, texts }: SharedServices,
  db: StoryPlayConfig['db'],
  { attempts, publication, submission, workspace, host }: WritingParts,
) {
  const storytellerLibrary = new StorytellerLibraryService(
    content.reading,
    content.search,
    library,
    access,
  );
  return new ToolCallService(
    [
      new LibraryListTool(storytellerLibrary),
      new LibrarySearchTool(storytellerLibrary),
      new LibraryReadTool(storytellerLibrary),
      new LibraryHistoryTool(storytellerLibrary),
      new PassageReadTool(publication),
      new FileTool(workspace, profiles, db),
      new SubmitTool(submission, attempts),
    ],
    new ToolCallRepository(db),
    texts,
    access,
    host,
    attempts,
  );
}

/** SP-317: the other left work of a recovery pass, in the order it is started. */
function createUpkeep(
  config: StoryPlayConfig,
  { reconciliation }: ModelExecutionServices,
  illustration: IllustrationService,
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
    (limits, signal) => illustration.recover(limits, signal),
    // SP-218: disposed jobs' stored images and provider jobs are deleted.
    async ({ rows }, signal) => {
      await images.drain({ rows, budgetMs: DISPOSAL_BUDGET_MS }, signal);
    },
    correctCosts,
  ];
}

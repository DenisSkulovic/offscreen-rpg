import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  createImageJobServices,
  type ImageJobServices,
  createModelExecutionServices,
  createStoredImageServices,
  DISPOSAL_BUDGET_MS,
  RECONCILIATION_BUDGET_MS,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import { createStoryServices } from '@offscreen/stories';
import { createStorytellerServices } from '@offscreen/storyteller';
import { createTextStore } from '@offscreen/text-versioning/store';
import { createTurnService } from '@offscreen/agents/turn';
import { AttemptRepository } from './attempts/attempt.repository.js';
import { AttemptService } from './attempts/attempt.service.js';
import { StoryErasureService } from './erasure/story-erasure.service.js';
import { IllustrationAnswerService } from './illustrations/illustration-answer.service.js';
import { IllustrationRepository } from './illustrations/illustration.repository.js';
import { IllustrationService } from './illustrations/illustration.service.js';
import { LibraryRepository } from './library/library.repository.js';
import { LibraryService } from './library/library.service.js';
import { StoryReadingRepository } from './reading/story-reading.repository.js';
import { StoryReadingService } from './reading/story-reading.service.js';
import { SpendingService } from './spending/spending.service.js';
import { StepAdmissionRepository } from './steps/admission/step-admission.repository.js';
import { StepAdmissionService } from './steps/admission/step-admission.service.js';
import { StoryCommandService } from './steps/story-command.service.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import { StoryAccessService } from './story/story-access.service.js';
import { StoryHostClient } from './story/story-host.client.js';
import type { StoryListener } from './story/story-host.types.js';
import { InspectionRepository } from './watching/inspection/inspection.repository.js';
import { InspectionService } from './watching/inspection/inspection.service.js';
import type { NoticeSource } from './watching/progress/notice.rules.js';
import { ProgressService } from './watching/progress/progress.service.js';
import { BriefingRepository } from './writing/briefing/briefing.repository.js';
import { BriefingService } from './writing/briefing/briefing.service.js';
import { LibraryHistoryTool } from './library/library-history.tool.js';
import { LibraryListTool } from './library/library-list.tool.js';
import { LibraryReadTool } from './library/library-read.tool.js';
import { LibrarySearchTool } from './library/library-search.tool.js';
import { PassageReadTool } from './writing/publication/passage-read.tool.js';
import { SubmitTool } from './writing/publication/submit.tool.js';
import { ToolCallRepository } from './writing/turn/tool-calls/tool-call.repository.js';
import { ToolCallService } from './writing/turn/tool-calls/tool-call.service.js';
import { FileTool } from './writing/turn/workspace/file.tool.js';
import { WorkspaceRepository } from './writing/turn/workspace/workspace.repository.js';
import { WorkspaceService } from './writing/turn/workspace/workspace.service.js';
import { PublicationRepository } from './writing/publication/publication.repository.js';
import { PublicationService } from './writing/publication/publication.service.js';
import { RecoveryService } from './writing/recovery/recovery.service.js';
import type { UpkeepTask } from './writing/recovery/recovery.types.js';
import { ModelStepService } from './writing/turn/model-step/model-step.service.js';
import type { WriterModels } from './writing/turn/model-step/writer-model.types.js';
import { StorytellerTurnService } from './writing/turn/storyteller-turn.service.js';
import { WritePassageService } from './writing/write-passage.service.js';

/** The parts both apps build on: other packages' services, who may act and what may be drawn. */
function createParts(config: StoryPlayConfig) {
  const { db, usage, clock, illustrations } = config;
  const stories = createStoryServices();
  const content = createDocumentCollectionServices();
  const modelExecution = createModelExecutionServices({
    db,
    usage,
    clock,
    suppliers: config.suppliers,
    generators: illustrations?.generators,
    storage: illustrations?.storage,
  });
  const texts = createTextStore();
  const access = new StoryAccessService(db, stories.stories, stories.members);
  return {
    stories,
    profiles: createStorytellerServices().pins,
    content,
    modelExecution,
    texts,
    access,
    spending: new SpendingService(db, usage, modelExecution, access),
    library: new LibraryService(
      content.reading,
      content.search,
      new LibraryRepository(),
      access,
    ),
    illustrationRecords: new IllustrationRepository(db, clock, texts),
  };
}

type Parts = ReturnType<typeof createParts>;

/**
 * The one boundary to the app, told of a change after this process's listeners, and what admits
 * and ends attempts and asks for illustrations behind it.
 */
function createStoryParts(
  config: StoryPlayConfig,
  parts: Parts,
  listeners: readonly StoryListener[],
) {
  const { db, clock, illustrations: images } = config;
  const { access, spending, stories } = parts;
  const host = new StoryHostClient(
    {
      ...config,
      ...(images && { startIllustration: images.startIllustration }),
    },
    listeners,
  );
  const attempts = new AttemptService(
    new AttemptRepository(db, clock),
    spending,
    access,
    host,
  );
  const admission = new StepAdmissionService(
    access,
    new StepAdmissionRepository(clock),
    stories.captures,
    spending,
    {
      policy: config.policy,
      routes: config.routes,
      modes: config.modes,
      deployment: config.deployment,
    },
  );
  const illustrations = new IllustrationService(
    access,
    parts.illustrationRecords,
    spending,
    parts.modelExecution.imageJobs,
    host,
  );
  return { host, attempts, admission, illustrations };
}

/** What answers participants, and development inspection, over one set of parts. */
export type StoryPlay = ReturnType<typeof createStoryPlay>;

/** Creates the services that answer participants and connects them, once per process. */
export function createStoryPlay(config: StoryPlayConfig) {
  const parts = createParts(config);
  const { access, spending, library, stories, profiles, texts } = parts;
  const progress = new ProgressService(access);
  const inspection =
    config.deployment === 'development'
      ? new InspectionService(
          access,
          new InspectionRepository(config.db, texts),
          spending,
          library,
          config.inspectors ?? [],
        )
      : null;
  const inspecting = inspection === null ? [] : [inspection];
  const { host, attempts, admission, illustrations } = createStoryParts(
    config,
    parts,
    [progress, ...inspecting],
  );
  return {
    commands: new StoryCommandService(
      spending,
      stories.creation,
      profiles,
      admission,
      host,
    ),
    reading: new StoryReadingService(
      access,
      new StoryReadingRepository(texts),
      illustrations,
      admission,
      stories.receipts,
      profiles,
    ),
    library,
    illustrations,
    progress,
    /** Trusted operation, called by the story's erasure (SP-130, SP-131). */
    erasure: new StoryErasureService(access, attempts, host, [
      texts,
      illustrations,
    ]),
    /** Null unless the deployment is development (SP-140). */
    inspection,
    /** The API calls it once, for the notices other processes publish (SP-180). */
    receiveNotices: (source: NoticeSource) =>
      progress.receiveNotices(source, inspecting),
  };
}

export type StoryPlayWorkerServices = ReturnType<
  typeof createStoryPlayWorkerServices
>;

/** Creates the services of the Worker and connects them: only it has models to write passages with. */
export function createStoryPlayWorkerServices(
  config: StoryPlayConfig,
  models: WriterModels,
) {
  const { db, clock } = config;
  const parts = createParts(config);
  const { host, attempts, illustrations } = createStoryParts(config, parts, []);
  const publication = new PublicationService(
    attempts,
    new PublicationRepository(db, clock, parts.texts),
    parts.library,
    parts.content.managed,
    parts.stories.captures,
    parts.access,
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
        parts.access,
        parts.illustrationRecords,
        host,
      ),
    });
  return {
    writePassage: createWritePassage(config, parts, {
      attempts,
      publication,
      host,
      models,
    }),
    recovery: new RecoveryService(
      attempts,
      publication,
      host,
      createUpkeep(config, parts.modelExecution, illustrations),
      config.policy,
      clock,
    ),
    imageJobs,
  };
}

interface WritingParts {
  readonly attempts: AttemptService;
  readonly publication: PublicationService;
  readonly host: StoryHostClient;
  readonly models: WriterModels;
}

/** One attempt from begin to end: the briefing, the turn with its tools, the publication. */
function createWritePassage(
  config: StoryPlayConfig,
  parts: Parts,
  { attempts, publication, host, models }: WritingParts,
) {
  const { db, clock } = config;
  const { access, profiles, library, texts } = parts;
  const toolCalls = createToolCalls(parts, db, { attempts, publication });
  return new WritePassageService(
    attempts,
    new BriefingService(
      new BriefingRepository(db, texts),
      parts.stories.captures,
      profiles,
      library,
      access,
      config.policy,
    ),
    new StorytellerTurnService(
      attempts,
      toolCalls,
      new ModelStepService(attempts, parts.spending, models, host),
      (ports) => createTurnService({ ...ports, now: () => clock().getTime() }),
    ),
    publication,
  );
}

/** The Storyteller's tools, in the order it is told of them. */
function createToolCalls(
  { access, library, profiles, texts }: Parts,
  db: StoryPlayConfig['db'],
  { attempts, publication }: Pick<WritingParts, 'attempts' | 'publication'>,
) {
  const workspace = new WorkspaceService(
    new WorkspaceRepository(db, texts),
    access,
  );
  return new ToolCallService(
    [
      new LibraryListTool(library),
      new LibrarySearchTool(library),
      new LibraryReadTool(library),
      new LibraryHistoryTool(library),
      new PassageReadTool(publication),
      new FileTool(workspace, profiles, db),
      new SubmitTool(publication, attempts, workspace),
    ],
    new ToolCallRepository(db, texts),
    access,
  );
}

/** SP-221: the other left work of a recovery pass, in the order it is started. */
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

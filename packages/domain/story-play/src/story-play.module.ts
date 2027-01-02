import {
  createTurnRecords,
  type TurnRecordService,
} from '@offscreen/agents/persistence';
import {
  createDocumentCollectionServices,
  type DocumentCollectionServices,
} from '@offscreen/document-collections';
import {
  createLibraryServices,
  type LibraryChangeService,
  type LibraryReadingService,
} from '@offscreen/library';
import {
  createModelExecutionServices,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import {
  createIllustrationServices,
  type IllustrationOfferService,
  type IllustrationRecordsService,
} from '@offscreen/illustrations';
import { createImageJobRecordServices } from '@offscreen/image-jobs';
import { createStoryServices } from '@offscreen/stories';
import { createStorytellerServices } from '@offscreen/storyteller';
import { createTextStore } from '@offscreen/text-versioning/store';
import { StoryErasureService } from './erasure/story-erasure.service.js';
import { StoryWordsRepository } from './erasure/story-words.repository.js';
import { PublishedPassageRepository } from './writing/publication/published-passage.repository.js';
import { PublishedPassageService } from './writing/publication/published-passage.service.js';
import { IllustrationPassageRepository } from './illustrations/illustration-passage.repository.js';
import { IllustrationService } from './illustrations/illustration.service.js';
import { LibraryRepository } from './library/library.repository.js';
import { LibraryService } from './library/library.service.js';
import { StoryReadingRepository } from './reading/story-reading.repository.js';
import { StoryReadingService } from './reading/story-reading.service.js';
import { PreparedSetupService } from './setup/prepared-setup.service.js';
import { SetupRepository } from './setup/setup.repository.js';
import { StorySetupService } from './setup/story-setup.service.js';
import { SpendingService } from './spending/spending.service.js';
import { StepAdmissionRepository } from './steps/admission/step-admission.repository.js';
import { StepAdmissionService } from './steps/admission/step-admission.service.js';
import { StoryCommandService } from './steps/story-command.service.js';
import { StoryStartService } from './steps/story-start.service.js';
import { createAttempts } from './story-play-attempts.module.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import { ParticipantService } from './story/participant.service.js';
import { StoryAccessService } from './story/story-access.service.js';
import { StorySettingRepository } from './story/story-setting.repository.js';
import { StoryHostClient } from './story/story-host.client.js';
import type { StoryListener } from './story/story-host.types.js';
import { InspectionRepository } from './watching/inspection/inspection.repository.js';
import { InspectionService } from './watching/inspection/inspection.service.js';
import type { NoticeSource } from './watching/progress/notice.rules.js';
import { ProgressService } from './watching/progress/progress.service.js';

/** What both apps build on: other packages' services, who may act and what may be drawn. */
export interface SharedServices {
  readonly stories: ReturnType<typeof createStoryServices>;
  readonly profiles: ReturnType<typeof createStorytellerServices>['pins'];
  readonly content: DocumentCollectionServices;
  readonly modelExecution: ModelExecutionServices;
  readonly texts: ReturnType<typeof createTextStore>;
  readonly turns: TurnRecordService;
  readonly access: StoryAccessService;
  readonly spending: SpendingService;
  /** The reads of a Library edition, whoever asks. */
  readonly libraryReading: LibraryReadingService;
  /** The check and the commit of a Library's changes. */
  readonly libraryChanges: LibraryChangeService;
  /** A participant's reads of a story's Libraries, and the documents at hand. */
  readonly library: LibraryService;
  readonly illustrationRecords: IllustrationRecordsService;
  readonly illustrationOffers: IllustrationOfferService;
  readonly illustrationPassages: IllustrationPassageRepository;
}

/** What the shared services are built from: nothing of what writing alone needs (SP-492). */
type SharedConfig = Pick<
  StoryPlayConfig,
  | 'db'
  | 'usage'
  | 'clock'
  | 'logger'
  | 'closures'
  | 'cacheBuiltinStorytellers'
  | 'illustrations'
>;

export function createSharedServices(config: SharedConfig): SharedServices {
  const { db, usage, clock, logger, illustrations } = config;
  const { pins: profiles } = createStorytellerServices({
    cacheBuiltins: config.cacheBuiltinStorytellers,
  });
  const stories = createStoryServices(profiles);
  const content = createDocumentCollectionServices();
  const modelExecution = createModelExecutionServices({
    db,
    usage,
    clock,
    logger,
  });
  const { imageJobs } = createImageJobRecordServices({
    db,
    clock,
    generators: illustrations?.generators,
    storage: illustrations?.storage,
  });
  const texts = createTextStore();
  const access = new StoryAccessService(
    db,
    stories.stories,
    new ParticipantService(stories.members, config.closures),
    stories.captures,
    stories.receipts,
    new StorySettingRepository(),
  );
  const libraries = createLibraryServices(content);
  const pictures = createIllustrationServices({
    db,
    clock,
    operations: usage.operations,
    imageJobs,
  });
  return {
    stories,
    profiles,
    content,
    modelExecution,
    texts,
    turns: createTurnRecords(db),
    access,
    spending: new SpendingService(db, usage, modelExecution, access),
    libraryReading: libraries.reading,
    libraryChanges: libraries.changes,
    library: new LibraryService(
      libraries.reading,
      new LibraryRepository(),
      access,
    ),
    illustrationRecords: pictures.records,
    illustrationOffers: pictures.offers,
    illustrationPassages: new IllustrationPassageRepository(),
  };
}

/**
 * The one boundary to the app, told of a change after this process's listeners, and what admits
 * and ends attempts and asks for illustrations behind it.
 */
export function createAttemptServices(
  config: StoryPlayConfig,
  shared: SharedServices,
  listeners: readonly StoryListener[],
) {
  const { clock, illustrations: images } = config;
  const { access, spending, texts } = shared;
  const host = new StoryHostClient(
    {
      ...config,
      ...(images && { startIllustration: images.startIllustration }),
    },
    listeners,
  );
  const { attempts, toolRuns } = createAttempts(config, shared, host);
  const admission = new StepAdmissionService(
    access,
    new StepAdmissionRepository(clock),
    shared.turns,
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
    shared.illustrationRecords,
    shared.illustrationPassages,
    texts,
    spending,
    host,
  );
  return { host, attempts, toolRuns, admission, illustrations };
}

/** The participant's commands; only the API composes them, and only it starts stories. */
function createCommands(
  { clock, starters }: StoryPlayConfig,
  shared: SharedServices,
  { admission, host }: Pick<AttemptServices, 'admission' | 'host'>,
): StoryCommandService {
  const { access, spending, texts, stories, library } = shared;
  const passages = new PublishedPassageService(
    new PublishedPassageRepository(clock),
    texts,
    access,
    shared.illustrationOffers,
  );
  return new StoryCommandService(
    spending,
    admission,
    host,
    new StorySetupService(
      access,
      admission,
      new SetupRepository(),
      stories.configurations,
      library,
    ),
    new StoryStartService(
      spending,
      stories.creation,
      shared.profiles,
      admission,
      access,
      new PreparedSetupService(
        shared.libraryChanges,
        access,
        passages,
        starters,
      ),
    ),
  );
}

/** A story's erasure: the one composition of it, whatever process erases (SP-130, SP-492). */
export function createErasure(
  { access, texts, illustrationRecords, stories, content }: SharedServices,
  { attempts, host }: Pick<AttemptServices, 'attempts' | 'host'>,
): StoryErasureService {
  return new StoryErasureService(
    access,
    attempts,
    host,
    [texts, new StoryWordsRepository(), illustrationRecords, stories.erasure],
    content.erasure,
  );
}

/** What the attempts of a process are built from. */
type AttemptServices = ReturnType<typeof createAttemptServices>;

/** What answers participants, and development inspection, over one set of shared services. */
export type StoryPlay = ReturnType<typeof createStoryPlay>;

/** Creates the services that answer participants and connects them, once per process. */
export function createStoryPlay(config: StoryPlayConfig) {
  const shared = createSharedServices(config);
  const { access, spending, library, profiles, texts } = shared;
  const progress = new ProgressService(access, config.subscriptionsPerProcess);
  const inspection =
    config.deployment === 'development'
      ? new InspectionService(
          access,
          new InspectionRepository(config.db),
          texts,
          spending,
          shared.libraryReading,
          config.inspectors ?? [],
        )
      : null;
  const inspecting = inspection === null ? [] : [inspection];
  const { host, attempts, admission, illustrations } = createAttemptServices(
    config,
    shared,
    [progress, ...inspecting],
  );
  return {
    commands: createCommands(config, shared, { admission, host }),
    reading: new StoryReadingService(
      access,
      new StoryReadingRepository(),
      texts,
      illustrations,
      admission,
      profiles,
    ),
    library,
    illustrations,
    progress,
    /** Trusted operation, called by the story's erasure (SP-130, SP-131). */
    erasure: createErasure(shared, { attempts, host }),
    /** Null unless the deployment is development (SP-140). */
    inspection,
    /** The API calls it once, for the notices other processes publish (SP-180). */
    receiveNotices: (source: NoticeSource) =>
      progress.receiveNotices(source, inspecting),
  };
}

/** SP-447: the check of a setup prepared ahead of a story; it needs no configuration or database. */
export function preparedSetupProblems(
  setup: Parameters<PreparedSetupService['findProblems']>[0],
): string[] {
  const { changes } = createLibraryServices(createDocumentCollectionServices());
  return new PreparedSetupService(changes).findProblems(setup);
}

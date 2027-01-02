// The inner services a specification case drives directly: an attempt begun under another
// execution, a publication or a workspace write raced against an erasure. Wired as the module does.
import { ParticipantService } from '../../src/story/participant.service.js';
import { openAccounts } from './open-accounts.js';
import { StorySettingRepository } from '../../src/story/story-setting.repository.js';
import {
  createToolCallRuns,
  createTurnRecords,
} from '@offscreen/agents/persistence';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createIllustrationServices } from '@offscreen/illustrations';
import { createLibraryServices } from '@offscreen/library';
import { fakeJobs } from './illustration-service-fixtures.js';
import { createModelExecutionServices } from '@offscreen/model-execution';
import { createStoryServices } from '@offscreen/stories';
import { createTextStore } from '@offscreen/text-versioning/store';
import { AttemptRepository } from '../../src/attempts/attempt.repository.js';
import { AttemptReportService } from '../../src/attempts/attempt-report.service.js';
import { AttemptTraceService } from '../../src/attempts/attempt-trace.service.js';
import { AttemptService } from '../../src/attempts/attempt.service.js';
import { SpendingService } from '../../src/spending/spending.service.js';
import { quietLogger } from './illustration-config.js';
import type { StoryPlayConfig } from '../../src/story-play-config.types.js';
import { StoryAccessService } from '../../src/story/story-access.service.js';
import { StoryHostClient } from '../../src/story/story-host.client.js';
import { PublicationRepository } from '../../src/writing/publication/publication.repository.js';
import { PublicationService } from '../../src/writing/publication/publication.service.js';
import { PublishedPassageRepository } from '../../src/writing/publication/published-passage.repository.js';
import { PublishedPassageService } from '../../src/writing/publication/published-passage.service.js';
import { SubmissionCheckService } from '../../src/writing/publication/submission-check.service.js';
import { WorkspaceRepository } from '../../src/writing/turn/workspace/workspace.repository.js';
import { WorkspaceService } from '../../src/writing/turn/workspace/workspace.service.js';

export function partsOf(config: StoryPlayConfig) {
  const { db, usage, clock } = config;
  const stories = createStoryServices();
  const content = createDocumentCollectionServices();
  const texts = createTextStore();
  const access = new StoryAccessService(
    db,
    stories.stories,
    new ParticipantService(stories.members, openAccounts),
    stories.captures,
    stories.receipts,
    new StorySettingRepository(),
  );
  const modelExecution = createModelExecutionServices({
    db,
    usage,
    clock,
    logger: quietLogger,
  });
  const spending = new SpendingService(db, usage, modelExecution, access);
  const attemptRecords = new AttemptRepository(db, clock);
  const host = new StoryHostClient(config, []);
  /** Nobody is told of a recorded call here. */
  const runs = createToolCallRuns({
    db,
    texts,
    scopes: {
      lock: async (tx, storyId) => {
        await access.lockStory(tx, storyId);
      },
      callRecorded: () => Promise.resolve(),
    },
  });
  const trace = new AttemptTraceService(
    modelExecution.calls,
    runs,
    config.routes,
  );
  const attempts = new AttemptService(
    attemptRecords,
    spending,
    access,
    host,
    texts,
    new AttemptReportService(attemptRecords, spending, trace, host, clock),
  );
  const turns = createTurnRecords(db);
  const records = new PublicationRepository(db);
  const workspace = new WorkspaceService(
    new WorkspaceRepository(db),
    turns,
    texts,
    access,
  );
  const library = createLibraryServices(content);
  const { offers } = createIllustrationServices({
    db,
    clock,
    operations: usage.operations,
    imageJobs: fakeJobs(),
  });
  const submission = new SubmissionCheckService(
    texts,
    workspace,
    library.reading,
    library.changes,
    access,
    offers,
  );
  const publication = new PublicationService(
    attempts,
    records,
    submission,
    library.changes,
    access,
    new PublishedPassageService(
      new PublishedPassageRepository(clock),
      texts,
      access,
      offers,
    ),
  );
  return {
    texts,
    access,
    attempts,
    publication,
    turns,
    runs,
    workspace,
  };
}

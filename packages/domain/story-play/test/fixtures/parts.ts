// The inner services a specification case drives directly: an attempt begun under another
// execution, a publication or a workspace write raced against an erasure. Wired as the module does.
import { StorySettingRepository } from '../../src/story/story-setting.repository.js';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createModelExecutionServices } from '@offscreen/model-execution';
import { createStoryServices } from '@offscreen/stories';
import { createTextStore } from '@offscreen/text-versioning/store';
import { AttemptRepository } from '../../src/attempts/attempt.repository.js';
import { AttemptService } from '../../src/attempts/attempt.service.js';
import { DocumentClassRepository } from '../../src/library/document-class.repository.js';
import { LibraryRepository } from '../../src/library/library.repository.js';
import { LibraryService } from '../../src/library/library.service.js';
import { SpendingService } from '../../src/spending/spending.service.js';
import type { StoryPlayConfig } from '../../src/story-play-config.types.js';
import { StoryAccessService } from '../../src/story/story-access.service.js';
import { StoryHostClient } from '../../src/story/story-host.client.js';
import { LibraryCommitService } from '../../src/writing/publication/library-commit.service.js';
import { PublicationRepository } from '../../src/writing/publication/publication.repository.js';
import { PublicationService } from '../../src/writing/publication/publication.service.js';
import { SubmissionCheckService } from '../../src/writing/publication/submission-check.service.js';
import { ToolCallRepository } from '../../src/writing/turn/tool-calls/tool-call.repository.js';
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
    stories.members,
    stories.captures,
    stories.receipts,
    new StorySettingRepository(),
  );
  const spending = new SpendingService(
    db,
    usage,
    createModelExecutionServices({ db, usage, clock }),
    access,
  );
  const attempts = new AttemptService(
    new AttemptRepository(db, clock),
    spending,
    access,
    new StoryHostClient(config, []),
  );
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
    new LibraryService(
      content.reading,
      new LibraryRepository(),
      classes,
      access,
    ),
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
  return {
    texts,
    access,
    attempts,
    publication,
    calls: new ToolCallRepository(db),
    workspace,
  };
}

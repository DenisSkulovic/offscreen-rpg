import { createToolCallRuns } from '@offscreen/agents/persistence';
import { AttemptReportService } from './attempts/attempt-report.service.js';
import { AttemptTraceService } from './attempts/attempt-trace.service.js';
import { AttemptRepository } from './attempts/attempt.repository.js';
import { AttemptService } from './attempts/attempt.service.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import type { SharedServices } from './story-play.module.js';
import type { StoryHostClient } from './story/story-host.client.js';

/** What ends attempts and tells of it, and the record of the tool calls that it reads. */
export function createAttempts(
  config: Pick<StoryPlayConfig, 'db' | 'clock'> &
    Partial<Pick<StoryPlayConfig, 'routes'>>,
  shared: SharedServices,
  host: StoryHostClient,
) {
  const { db, clock } = config;
  const { access, spending, texts } = shared;
  const toolRuns = createToolCallRuns({
    db,
    texts,
    scopes: {
      lock: async (tx, storyId) => {
        await access.lockStory(tx, storyId);
      },
      callRecorded: (storyId) => host.announceSilently(storyId),
    },
  });
  const trace =
    config.routes &&
    new AttemptTraceService(
      shared.modelExecution.calls,
      toolRuns,
      config.routes,
    );
  const attemptRecords = new AttemptRepository(db, clock);
  const attempts = new AttemptService(
    attemptRecords,
    spending,
    access,
    host,
    texts,
    new AttemptReportService(attemptRecords, spending, trace, host, clock),
  );
  return { attempts, toolRuns };
}

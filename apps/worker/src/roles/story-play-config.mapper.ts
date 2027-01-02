import type { ObjectStorage } from '@offscreen/object-storage';
import {
  composeStoryPlayConfig,
  type StoryPlayConfig,
} from '@offscreen/story-play';
import { PreviewPublisherClient } from '@offscreen/story-play/inspection';
import type { StoryWorkflowClient } from '@offscreen/story-play/worker';
import type { StoryPlaySettings } from '../config/env.schema.js';
import type { RoleReports } from '../host/worker-host.types.js';
import { attemptEndLevel } from './story-play-records.rules.js';

/** The role's connections, settings and logger, as its module opened them. */
interface RoleParts extends Pick<StoryPlayConfig, 'db' | 'closures'> {
  readonly storage: ObjectStorage;
  readonly settings: Pick<
    StoryPlaySettings,
    'OFFSCREEN_DEPLOYMENT' | 'STORYTELLER_REVISION_CACHE' | 'writerRoutes'
  >;
  readonly workflows: Pick<
    StoryWorkflowClient,
    'startAttempt' | 'lookupExecution' | 'startIllustration'
  >;
  readonly notices: {
    readonly previews:
      ConstructorParameters<typeof PreviewPublisherClient>[0] | undefined;
    publishHint(storyId: string): Promise<void>;
  };
  readonly recordAttempt?: StoryPlayConfig['recordAttempt'] | undefined;
  readonly logger: Pick<RoleReports['logger'], 'info' | 'warn' | 'error'>;
}

/** Story Play's settings over the role's connections. */
export function toStoryPlayConfig(role: RoleParts): StoryPlayConfig {
  const { db, storage, settings, workflows, notices, logger, recordAttempt } =
    role;
  const publisher =
    notices.previews && new PreviewPublisherClient(notices.previews);
  return composeStoryPlayConfig({
    db,
    closures: role.closures,
    // Development only where the deployment is one (WRK-53).
    deployment:
      settings.OFFSCREEN_DEPLOYMENT === 'development-poc'
        ? 'development'
        : 'release',
    routes: settings.writerRoutes,
    cacheBuiltinStorytellers: settings.STORYTELLER_REVISION_CACHE === 'on',
    startAttempt: (attemptId, actorId) =>
      workflows.startAttempt(attemptId, actorId),
    lookupExecution: (attempt) => workflows.lookupExecution(attempt),
    ...(publisher && {
      preview: (attemptId: string, step: number) =>
        publisher.openStep(attemptId, step),
    }),
    // Identities and codes only (SP-224): one record for each report (WRK-64).
    attemptEnded: (report) => {
      logger[attemptEndLevel(report.outcome)](report, 'story attempt ended');
    },
    // The trace of each ended attempt, where one is taken (WRK-55).
    ...(recordAttempt && { recordAttempt }),
    logger,
    illustrations: {
      storage,
      startIllustration: (job) => workflows.startIllustration(job),
    },
    notify: (storyId) => notices.publishHint(storyId),
  });
}

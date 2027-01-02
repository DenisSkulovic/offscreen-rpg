import { randomUUID } from 'node:crypto';

import { createAccountClosures } from '@offscreen/authn';
import type { Db } from '@offscreen/db';
import { createModelServices } from '@offscreen/models/execution';
import { composeStoryPlayConfig, createStoryPlay } from '@offscreen/story-play';
import type { StoryPlayEnvironment } from '@offscreen/story-play';
import {
  createAttemptActivities,
  createStoryPlayWorkerServices,
  createStoryWorkflowClient,
  storyAttemptWorkflowId,
} from '@offscreen/story-play/worker';

import type { PlayableCase } from '../cases/case.types.js';
import type { ReplyQueueState } from './reply-queue.state.js';
import { SCRIPTED_ROUTE } from './scripted-route.types.js';
import type { TemporalServerClient } from './temporal-server.client.js';
import { PERSON, STARTER } from './trial.types.js';
import type { TrialStory } from './trial.types.js';

interface TrialSurroundings {
  readonly db: Db;
  readonly temporal: TemporalServerClient;
  readonly logger: StoryPlayEnvironment['logger'];
}

/** Story Play over the database of one trial, with a Worker whose only model is the scripted one (EVL-27). */
export async function createTrialStory(
  { db, temporal, logger }: TrialSurroundings,
  { content, documents }: PlayableCase,
  { script, record }: ReplyQueueState,
): Promise<TrialStory> {
  const client = temporal.createClient();
  const taskQueue = `storyteller-evaluation-${randomUUID()}`;
  const workflows = createStoryWorkflowClient(client, taskQueue);
  let latestAttempt = '';
  const starter = {
    text: content.prompt,
    setup: { documents, atHand: content.atHand },
  };
  const config = composeStoryPlayConfig({
    db,
    logger,
    closures: createAccountClosures(db),
    deployment: 'development',
    routes: { scripted: SCRIPTED_ROUTE },
    cacheBuiltinStorytellers: false,
    starters: {
      getTemplate: (key) => (key === STARTER ? starter : undefined),
    },
    startAttempt: async (attemptId, actorId) => {
      latestAttempt = attemptId;
      await workflows.startAttempt(attemptId, actorId);
    },
    notify: () => undefined,
    inspectors: [PERSON.userId],
  });
  const scripted = createModelServices({
    settings: SCRIPTED_ROUTE,
    transport: { kind: 'scripted', script },
    record,
  });
  const worker = await temporal.createWorker(
    taskQueue,
    createAttemptActivities(
      createStoryPlayWorkerServices(config, { scripted }),
    ),
  );
  const { commands, reading, library, inspection } = createStoryPlay(config);
  if (!inspection) {
    throw new Error('this deployment has no inspection');
  }
  return {
    commands,
    reading,
    library,
    inspection,
    worker,
    latestAttempt: () => latestAttempt,
    awaitLatestAttempt: async () => {
      const workflow = storyAttemptWorkflowId(latestAttempt);
      await client.workflow.getHandle(workflow).result();
    },
  };
}

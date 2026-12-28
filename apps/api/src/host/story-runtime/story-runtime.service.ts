import type { RedisClient } from '@offscreen/cache';
import { createContentPackageServices } from '@offscreen/content-packages';
import type { Db } from '@offscreen/db';
import {
  createObjectStorage,
  type ObjectStorage,
} from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import {
  composeStoryPlayConfig,
  createStoryPlay,
  type StoryPlay,
} from '@offscreen/story-play';
import { offscreenDeploymentSchema } from '@offscreen/story-play/schemas';
import {
  createStoryWorkflowClient,
  type StoryWorkflowClient,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import {
  readInspectionConfig,
  readPreviewSubscriberUrl,
  readStoryConfig,
} from '../../config/env.rules.js';
import type { StoryRuntimeDependencies } from '../../modules/story-play/story-play.providers.js';
import { ExecutionTraceClient } from './execution-trace.client.js';
import { StoryHintsClient } from './story-hints.client.js';

type Environment = Record<string, string | undefined>;
type StoryConfig = NonNullable<ReturnType<typeof readStoryConfig>>;
type Inspectors = NonNullable<
  ReturnType<typeof readInspectionConfig>['DEV_INSPECTORS']
>;
type Stop = (() => Promise<void>) | undefined;

/** The connections one open holds. */
type Connections = Readonly<{
  objects: ReturnType<typeof createObjectStorage>;
  connection: Connection;
  workflows: StoryWorkflowClient;
}>;

/** What closing has to end, in this order. */
type Held = Readonly<{
  notices: Promise<Stop>;
  previews: Promise<Stop>;
  subscriber: Readonly<{ close: () => void }>;
}> &
  Connections;

export class StoryRuntimeService {
  constructor(private readonly logger: Logger) {}

  /**
   * The process connections of the story routes; empty without story settings. Redis carries
   * content-free hints and, for development inspection, preview text on its own user, so
   * startup does not wait for it.
   */
  async open(
    env: Environment,
    /** The process's client, connected and closed by its owner; required with story settings. */
    redis: RedisClient | undefined,
    db: Db,
  ): Promise<StoryRuntimeDependencies> {
    // Parsed first: a refused inspection setting stops startup with or without story settings.
    const inspectors = readInspectionConfig(env).DEV_INSPECTORS ?? [];
    const previewUrl = readPreviewSubscriberUrl(env);
    const config = readStoryConfig(env);
    if (!config) {
      return {};
    }
    if (!redis) {
      throw new Error('story settings need the process Redis client');
    }
    const release = await createContentPackageServices().starterReleases.read(
      config.starterContentDir,
    );
    // Connected before Redis, so a failure here leaves nothing open.
    const connections = await this.connectTemporal(config);
    const hints = new StoryHintsClient(redis, this.logger);
    const subscriber = hints.openSubscriber();
    const storyPlay = this.composeStoryPlay(env, config, {
      db,
      inspectors,
      hints,
      ...connections,
    });
    const { inspection } = storyPlay;
    const held: Held = {
      ...connections,
      subscriber,
      // Worker notices reach this process's readers.
      notices: subscriber.receive((notices) =>
        storyPlay.receiveNotices(notices),
      ),
      // The Worker's previews, on the dedicated user: only with inspection and its own setting.
      previews: inspection
        ? this.openPreviews(previewUrl, hints, inspection)
        : Promise.resolve(undefined),
    };
    return {
      release,
      storyPlay,
      ...(inspection && { dev: { inspection, inspectors } }),
      close: this.closeOnce(held),
    };
  }

  private async connectTemporal(config: StoryConfig): Promise<Connections> {
    const { address, namespace, taskQueue, payloadKeys } = config.temporal;
    const objects = createObjectStorage(config.objectStorage);
    // The Worker's converter: it must be able to read what this Client starts.
    const dataConverter = createDataConverter({
      keyRing: payloadKeys,
      claimCheck: { storage: objects, namespace },
    });
    const connection = await Connection.connect({ address });
    const client = new Client({
      connection,
      namespace,
      dataConverter,
      interceptors: { workflow: [new ExecutionTraceClient()] },
    });
    return {
      objects,
      connection,
      workflows: createStoryWorkflowClient(client, taskQueue),
    };
  }

  private composeStoryPlay(
    env: Environment,
    config: StoryConfig,
    parts: Connections &
      Readonly<{ db: Db; inspectors: Inspectors; hints: StoryHintsClient }>,
  ): StoryPlay {
    const { db, inspectors, hints, workflows, objects } = parts;
    const deployment = offscreenDeploymentSchema
      .optional()
      .parse(env.OFFSCREEN_DEPLOYMENT);
    return createStoryPlay(
      composeStoryPlayConfig({
        db,
        deployment:
          deployment === 'development-poc' ? 'development' : 'release',
        routes: config.writerRoutes,
        cacheBuiltinStorytellers: config.cacheBuiltinStorytellers,
        inspectors,
        logger: this.logger,
        illustrations: this.illustrations(objects, workflows),
        // A failed start is left to recovery (API-33); only this fixed text is logged.
        startAttempt: (attemptId) =>
          workflows.startAttempt(attemptId).catch(() => {
            this.logger.warn(
              'story play attempt start failed; left to recovery',
            );
          }),
        notify: (storyId) => hints.publishHint(storyId),
      }),
    );
  }

  /** Live generation stays disabled: the composer offers only the development generator (SP-211). */
  private illustrations(
    storage: ObjectStorage,
    workflows: StoryWorkflowClient,
  ) {
    return {
      storage,
      // A failed start is left to recovery (SP-221); only this fixed text is logged.
      startIllustration: (
        job: Parameters<StoryWorkflowClient['startIllustration']>[0],
      ) =>
        workflows.startIllustration(job).catch(() => {
          this.logger.warn(
            'story play illustration start failed; left to recovery',
          );
        }),
    };
  }

  private async openPreviews(
    url: string | undefined,
    hints: StoryHintsClient,
    inspection: NonNullable<StoryPlay['inspection']>,
  ): Promise<Stop> {
    if (url === undefined) {
      return undefined;
    }
    return hints.receivePreviews(url, (previews) =>
      inspection.receivePreviews(previews),
    );
  }

  /** Idempotent: a failed startup and the app's shutdown may both close. */
  private closeOnce(held: Held): () => Promise<void> {
    let closed: Promise<void> | undefined;
    return () => (closed ??= this.close(held));
  }

  private async close(held: Held): Promise<void> {
    await (await held.notices)?.().catch(() => undefined);
    await (await held.previews)?.().catch(() => undefined);
    held.subscriber.close();
    held.objects.destroy();
    await held.connection.close();
  }
}

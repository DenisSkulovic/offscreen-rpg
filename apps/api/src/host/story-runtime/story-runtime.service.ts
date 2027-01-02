import type { RedisClient } from '@offscreen/cache';
import { createAccountClosures } from '@offscreen/authn';
import {
  createStoryStarterServices,
  type StarterRelease,
} from '@offscreen/story-starters';
import type { Db } from '@offscreen/db';
import {
  createObjectStorage,
  type ObjectStorage,
} from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import { TemporalStartCalls } from '@offscreen/observability/temporal-starts';
import {
  composeStoryPlayConfig,
  createStoryPlay,
  preparedSetupProblems,
  type StoryPlay,
} from '@offscreen/story-play';
import { offscreenDeploymentSchema } from '@offscreen/story-play/schemas';
import {
  createStoryWorkflowClient,
  type StoryWorkflowClient,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import {
  Client,
  Connection,
  defaultGrpcRetryOptions,
  makeGrpcRetryInterceptor,
} from '@temporalio/client';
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
type Closable = Readonly<{ close: () => void }>;

/** Policy (API-33): how long one start of a passage or a picture is tried. */
const START_DEADLINE_MS = 2_000;
/** Policy (API-108): how long the look at Temporal takes, when the connection is made. */
const REACH_DEADLINE_MS = 5_000;
/** Policy (API-110): the longest wait between two tries to connect; gRPC's own is 2 minutes. */
const RECONNECT_WAIT_MS = 5_000;
/**
 * Policy (API-33, API-108): the longest pause before a call is tried again. A deadline does not cut
 * a pause, and the SDK's own grow to 5 s and take no setting.
 */
const RETRY_WAIT_MS = 1_000;

/**
 * All the API asks of Temporal. The Workflow client stays behind it, so that every call has a
 * deadline and is waited for before the connection closes.
 */
type Temporal = Pick<
  StoryWorkflowClient,
  'startAttempt' | 'startIllustration'
> &
  Readonly<{ close: () => Promise<void> }>;

/** The connections one open holds. */
type Connections = Readonly<{
  objects: ReturnType<typeof createObjectStorage>;
  temporal: Temporal;
}>;

/** What closing has to end, in this order. */
type Held = Readonly<{
  previews: Closable | undefined;
  notices: Closable;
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
    const release = await createStoryStarterServices(
      preparedSetupProblems,
    ).starterReleases.read(config.starterContentDir);
    // Made before Redis, so a refused Temporal address leaves nothing open.
    const connections = this.connectTemporal(config);
    const hints = new StoryHintsClient(redis, this.logger);
    const storyPlay = this.composeStoryPlay(env, config, {
      db,
      inspectors,
      hints,
      release,
      ...connections,
    });
    const { inspection } = storyPlay;
    const held: Held = {
      ...connections,
      // Worker notices reach this process's readers.
      notices: hints.openSubscriber((source) =>
        storyPlay.receiveNotices(source),
      ),
      // The Worker's previews, on the dedicated user: only with inspection and its own setting.
      previews:
        inspection && previewUrl !== undefined
          ? hints.receivePreviews(previewUrl, (source) =>
              inspection.receivePreviews(source),
            )
          : undefined,
    };
    return {
      release,
      storyPlay,
      ...(inspection && { dev: { inspection, inspectors } }),
      close: this.closeOnce(held),
    };
  }

  /** Waits for nothing from Temporal (API-107): it connects in the background. */
  private connectTemporal(config: StoryConfig): Connections {
    const { address, namespace, taskQueue, payloadKeys } = config.temporal;
    const objects = createObjectStorage(config.objectStorage);
    // The Worker's converter: it must be able to read what this Client starts.
    const dataConverter = createDataConverter({
      keyRing: payloadKeys,
      claimCheck: { storage: objects, namespace },
    });
    const connection = Connection.lazy({
      address,
      connectTimeout: REACH_DEADLINE_MS,
      channelArgs: { 'grpc.max_reconnect_backoff_ms': RECONNECT_WAIT_MS },
      // In place of the SDK's own retry, which these replace.
      interceptors: [this.retryWithShortPauses()],
    });
    const client = new Client({
      connection,
      namespace,
      dataConverter,
      interceptors: {
        workflow: [new ExecutionTraceClient(), new TemporalStartCalls()],
      },
    });
    const workflows = createStoryWorkflowClient(client, taskQueue);
    return { objects, temporal: this.holdCalls(connection, workflows) };
  }

  /** The SDK's retry, with what it tries again and how often, and no pause over the limit. */
  private retryWithShortPauses() {
    const options = defaultGrpcRetryOptions();
    return makeGrpcRetryInterceptor({
      ...options,
      delayFunction: (attempt, status) =>
        Math.min(RETRY_WAIT_MS, options.delayFunction(attempt, status)),
    });
  }

  private holdCalls(
    connection: Connection,
    workflows: StoryWorkflowClient,
  ): Temporal {
    /** Closing under a call that is still tried would end the process (API-109). */
    const inFlight = new Set<Promise<void>>();
    const hold = (call: Promise<void>): Promise<void> => {
      inFlight.add(call);
      return call.finally(() => inFlight.delete(call));
    };
    const start = (call: () => Promise<void>): Promise<void> =>
      hold(connection.withDeadline(Date.now() + START_DEADLINE_MS, call));
    // A wrong address no longer stops the start, so it is said here, once (API-108).
    const look = connection.ensureConnected().catch(() => {
      this.logger.error('temporal cannot be reached');
    });
    return {
      startAttempt: (attemptId, actorId) =>
        start(() => workflows.startAttempt(attemptId, actorId)),
      startIllustration: (job) => start(() => workflows.startIllustration(job)),
      close: async () => {
        await look;
        // Again while there are any: a start may begin while this waits.
        while (inFlight.size > 0) {
          await Promise.allSettled(inFlight);
        }
        await connection.close();
      },
    };
  }

  private composeStoryPlay(
    env: Environment,
    config: StoryConfig,
    parts: Connections &
      Readonly<{
        db: Db;
        inspectors: Inspectors;
        hints: StoryHintsClient;
        release: StarterRelease;
      }>,
  ): StoryPlay {
    const { db, inspectors, hints, release, temporal, objects } = parts;
    const deployment = offscreenDeploymentSchema
      .optional()
      .parse(env.OFFSCREEN_DEPLOYMENT);
    return createStoryPlay(
      composeStoryPlayConfig({
        db,
        closures: createAccountClosures(db),
        starters: release,
        deployment:
          deployment === 'development-poc' ? 'development' : 'release',
        routes: config.writerRoutes,
        cacheBuiltinStorytellers: config.cacheBuiltinStorytellers,
        subscriptionsPerProcess: config.streamsPerProcess,
        inspectors,
        logger: this.logger,
        illustrations: this.illustrations(objects, temporal),
        // A failed start is left to recovery (API-33); only this fixed text is logged.
        startAttempt: (attemptId, actorId) =>
          temporal.startAttempt(attemptId, actorId).catch(() => {
            this.logger.warn(
              'story play attempt start failed; left to recovery',
            );
          }),
        notify: (storyId) => hints.publishHint(storyId),
      }),
    );
  }

  /** Live generation stays disabled: the composer offers only the development generator (SP-211). */
  private illustrations(storage: ObjectStorage, temporal: Temporal) {
    return {
      storage,
      // A failed start is left to recovery (SP-221); only this fixed text is logged.
      startIllustration: (job: Parameters<Temporal['startIllustration']>[0]) =>
        temporal.startIllustration(job).catch(() => {
          this.logger.warn(
            'story play illustration start failed; left to recovery',
          );
        }),
    };
  }

  /** Idempotent: a failed startup and the app's shutdown may both close. */
  private closeOnce(held: Held): () => Promise<void> {
    let closed: Promise<void> | undefined;
    return () => (closed ??= this.close(held));
  }

  /** Waits for nothing from Redis (API-96). */
  private async close(held: Held): Promise<void> {
    held.previews?.close();
    held.notices.close();
    held.objects.destroy();
    await held.temporal.close();
  }
}

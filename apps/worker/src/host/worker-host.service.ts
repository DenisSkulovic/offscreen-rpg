// The process's life around its one role: telemetry first, then the role on its task queue until
// a shutdown, then the flush and the exit. Until telemetry has started, nothing that loads Pino,
// PostgreSQL, Redis or the Temporal SDK may be imported here (WRK-33): the rest is type imports.
import type { Server } from 'node:http';
import type { Logger } from '@offscreen/observability';
import { readTelemetryConfig } from '@offscreen/observability/config';
import type { startTelemetry } from '@offscreen/observability/startup';
import { ConfigurationError } from '../config/env.errors.js';
import type { WorkerConfig } from '../config/env.schema.js';
import type { HealthProbes, HealthServer } from './health.server.js';
import type { HostedRole } from './queue/task-queue.types.js';
import { StopState } from './stop.state.js';
import type {
  AttemptEnded,
  HostComposition,
  RoleLog,
} from './worker-host.types.js';
import {
  attemptEndLevel,
  isExportedScope,
  roleDiagnosticMessage,
} from './worker-record.rules.js';

type Environment = Record<string, string | undefined>;
type StartTelemetry = typeof startTelemetry;
type Queue = ReturnType<HostComposition['createTaskQueue']>;

/** A stop that drained, a start that a signal ended, or a failure. */
type End = 'drained' | 'unstarted' | 'failed';

/** How far the process is in its life, as readiness asks it. */
interface Phase {
  readonly isStarted: () => boolean;
  readonly isStopping: () => boolean;
}

const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

export class WorkerHostService {
  constructor(
    private readonly startTelemetry: StartTelemetry,
    private readonly health: Pick<HealthServer, 'listen'>,
    private readonly load: () => Promise<HostComposition>,
    private readonly exit: (code: number) => void,
  ) {}

  /** Runs the role between telemetry's start and its flush; a failure exits 1 only after both. */
  async startProcess(env: Environment): Promise<void> {
    // Heard from the first moment: the first process of a container ignores what nobody handles.
    const stop = new StopState();
    const unlisten = this.listenSignals(stop);
    const opened = this.openTelemetry(env);
    if (opened === undefined) {
      unlisten();
      this.exit(1);
      return;
    }
    let end: End = 'failed';
    try {
      const composition = await this.load();
      end = await this.serveRole(composition, opened.level, env, stop);
    } catch {
      // The role's own failures are recorded; this one has arbitrary text and maybe no logger.
      console.error('Worker host could not start');
    } finally {
      await opened.telemetry.shutdown();
      // Kept until here, so a second signal does not end the process before its last records.
      unlisten();
    }
    // A start that did not get to serve can leave connections open that keep the process alive.
    if (end !== 'drained') {
      this.exit(end === 'unstarted' ? 0 : 1);
    }
  }

  /** Undefined after a refusal. Both refusals precede the logger, so they are printed locally. */
  private openTelemetry(env: Environment) {
    let config: ReturnType<typeof readTelemetryConfig>;
    try {
      config = readTelemetryConfig(env);
    } catch (error) {
      // The reader names variables only.
      console.error(error instanceof Error ? error.message : String(error));
      return undefined;
    }
    try {
      const telemetry = this.startTelemetry({
        serviceName: 'game-worker',
        enabled: config.enabled,
        endpoint: config.endpoint,
        deployment: config.deployment,
        // Only declared scopes leave the process: other libraries' spans may carry content.
        traces: true,
        admitSpan: (span) => isExportedScope(span.instrumentationScope.name),
        postgres: config.deployment === 'development',
      });
      return { level: config.level, telemetry };
    } catch {
      // The SDK's own errors are arbitrary text.
      console.error('Worker telemetry could not start');
      return undefined;
    }
  }

  /**
   * How the role's life ended. Log records are exported, so they hold only fixed text and the
   * fields of a unit or attempt-end report: nothing from an error.
   */
  private async serveRole(
    composition: HostComposition,
    level: string,
    env: Environment,
    stop: StopState,
  ): Promise<End> {
    const logger = composition.createWorkerLogger(level);
    logger.info('worker starting');
    try {
      const settings = composition.readSettings(env);
      const create = () =>
        composition.createRole(
          env,
          settings,
          this.roleLog(logger),
          this.attemptEndLog(logger),
        );
      const openQueue = async (role: HostedRole) => {
        const queue = composition.createTaskQueue(settings, logger);
        await queue.open(role);
        return queue;
      };
      const end = await this.startRole(create, openQueue, settings, stop);
      logger.info('worker stopped');
      return end;
    } catch (error) {
      // stderr is not exported; a configuration refusal names variables only.
      if (error instanceof ConfigurationError) {
        console.error(error.message);
      }
      logger.error('worker failed');
      return 'failed';
    }
  }

  private roleLog(logger: Logger): RoleLog {
    return (message) => {
      logger.error(roleDiagnosticMessage(message));
    };
  }

  private attemptEndLog(logger: Logger): AttemptEnded {
    return (report) => {
      logger[attemptEndLevel(report.outcome)](report, 'story attempt ended');
    };
  }

  /**
   * Composes the role, opens its queue and serves it. A signal ends the start after the step in
   * hand, which each client bounds, and what was opened is closed again.
   */
  private async startRole(
    create: () => Promise<HostedRole>,
    openQueue: (role: HostedRole) => Promise<Queue>,
    settings: WorkerConfig,
    stop: StopState,
  ): Promise<End> {
    const role = stop.requested ? undefined : await create();
    if (role === undefined) {
      return 'unstarted';
    }
    const queue = stop.requested ? undefined : await openQueue(role);
    if (queue === undefined || stop.requested) {
      await this.release(role, queue, settings.WORKER_SHUTDOWN_CLEANUP_MS);
      return 'unstarted';
    }
    stop.limit(
      settings.WORKER_SHUTDOWN_GRACE_MS + settings.WORKER_SHUTDOWN_CANCEL_MS,
    );
    await this.hostRole(queue, role, settings, stop);
    return 'drained';
  }

  /** Serves the role on its queue, with its health surface, until a shutdown. */
  private async hostRole(
    queue: Queue,
    role: HostedRole,
    settings: WorkerConfig,
    stop: StopState,
  ): Promise<void> {
    let started = false;
    let health: Server | undefined;
    try {
      health = await this.health.listen(
        this.probes(queue, role, settings.HEALTH_READY_TIMEOUT_MS, {
          isStarted: () => started,
          isStopping: () => stop.requested,
        }),
        settings.HEALTH_HOST,
        settings.HEALTH_PORT,
        settings.HEALTH_READY_TIMEOUT_MS,
      );
      await Promise.race([role.start(), stop.expired]);
      started = true;
      await this.runUntilStopped(queue, stop);
    } finally {
      health?.close();
      try {
        // After an expired stop, units may still hold these resources; the process exits instead.
        if (!stop.timedOut) {
          await this.release(role, queue, settings.WORKER_SHUTDOWN_CLEANUP_MS);
        }
      } finally {
        this.finishStop(queue, stop);
      }
    }
  }

  /** A signal asks for the stop. Returns the removal of the listeners. */
  private listenSignals(stop: StopState): () => void {
    const ask = () => void stop.request();
    for (const signal of SHUTDOWN_SIGNALS) {
      process.on(signal, ask);
    }
    return () => {
      for (const signal of SHUTDOWN_SIGNALS) {
        process.off(signal, ask);
      }
    };
  }

  private probes(
    queue: Queue,
    role: HostedRole,
    timeoutMs: number,
    phase: Phase,
  ): HealthProbes {
    return {
      live: () => queue.state() !== 'FAILED',
      started: () => phase.isStarted(),
      ready: async () =>
        phase.isStarted() &&
        !phase.isStopping() &&
        queue.state() === 'RUNNING' &&
        this.dependenciesReady(queue, role, timeoutMs),
    };
  }

  /** The Temporal frontend serves, asked within the readiness bound, and the role's check passes. */
  private async dependenciesReady(
    queue: Queue,
    role: HostedRole,
    timeoutMs: number,
  ): Promise<boolean> {
    if (!(await queue.isServing(timeoutMs))) {
      return false;
    }
    await role.checkReady();
    return true;
  }

  private async runUntilStopped(queue: Queue, stop: StopState): Promise<void> {
    const running = queue.runWorker();
    // Also a stop that was asked for before the queue ran; one that has stopped cannot be asked.
    stop.whenRequested(() => {
      if (queue.state() === 'RUNNING') {
        queue.shutdown();
      }
    });
    await Promise.race([running, stop.expired]);
    if (!stop.requested) {
      throw new Error('The Temporal Worker stopped without a shutdown');
    }
  }

  /** The role's resources, then the queue's connection, given up after `limitMs`. */
  private async release(
    role: HostedRole,
    queue: Queue | undefined,
    limitMs: number,
  ): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('The cleanup did not end in time'));
      }, limitMs);
    });
    const close = async () => {
      await role.close();
      await queue?.close();
    };
    try {
      await Promise.race([close(), expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  private finishStop(queue: Queue, stop: StopState): void {
    const tookMs = stop.finish();
    if (tookMs !== undefined) {
      queue.recordDrain(tookMs);
    }
  }
}

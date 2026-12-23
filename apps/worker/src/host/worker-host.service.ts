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
    const opened = this.openTelemetry(env);
    if (opened === undefined) {
      this.exit(1);
      return;
    }
    let succeeded = false;
    try {
      const composition = await this.load();
      succeeded = await this.serveRole(composition, opened.level, env);
    } catch {
      // The role's own failures are recorded; this one has arbitrary text and maybe no logger.
      console.error('Worker host could not start');
    } finally {
      await opened.telemetry.shutdown();
    }
    // A failed start can leave connections open that would keep the process alive.
    if (!succeeded) {
      this.exit(1);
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
   * Whether the role ran to a clean stop. Log records are exported, so they hold only fixed text
   * and the fields of a unit or attempt-end report: nothing from an error.
   */
  private async serveRole(
    composition: HostComposition,
    level: string,
    env: Environment,
  ): Promise<boolean> {
    const logger = composition.createWorkerLogger(level);
    logger.info('worker starting');
    try {
      const settings = composition.readSettings(env);
      const role = await composition.createRole(
        env,
        settings,
        this.roleLog(logger),
        this.attemptEndLog(logger),
      );
      const queue = composition.createTaskQueue(settings, logger);
      await this.hostRole(queue, role, settings);
      logger.info('worker stopped');
      return true;
    } catch (error) {
      // stderr is not exported; a configuration refusal names variables only.
      if (error instanceof ConfigurationError) {
        console.error(error.message);
      }
      logger.error('worker failed');
      return false;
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

  /** Serves the role on its queue, with its health surface and signals, until a shutdown. */
  private async hostRole(
    queue: Queue,
    role: HostedRole,
    settings: WorkerConfig,
  ): Promise<void> {
    await queue.open(role);
    const stop = new StopState(
      settings.WORKER_SHUTDOWN_GRACE_MS + settings.WORKER_SHUTDOWN_CANCEL_MS,
    );
    const unlisten = this.listenSignals(queue, stop);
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
          await this.release(queue, role);
        }
      } finally {
        this.finishStop(queue, stop);
        // Kept until here, so a second signal during cleanup does not end the process early.
        unlisten();
      }
    }
  }

  /** A signal asks the queue to drain. Returns the removal of the listeners. */
  private listenSignals(queue: Queue, stop: StopState): () => void {
    const drain = () => {
      if (stop.request() && queue.state() === 'RUNNING') {
        queue.shutdown();
      }
    };
    for (const signal of SHUTDOWN_SIGNALS) {
      process.on(signal, drain);
    }
    return () => {
      for (const signal of SHUTDOWN_SIGNALS) {
        process.off(signal, drain);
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
    if (stop.requested) {
      queue.shutdown();
    }
    await Promise.race([running, stop.expired]);
    if (!stop.requested) {
      throw new Error('The Temporal Worker stopped without a shutdown');
    }
  }

  /** The role's resources, then the queue's connection. */
  private async release(queue: Queue, role: HostedRole): Promise<void> {
    await role.close();
    await queue.close();
  }

  private finishStop(queue: Queue, stop: StopState): void {
    const tookMs = stop.finish();
    if (tookMs !== undefined) {
      queue.recordDrain(tookMs);
    }
  }
}

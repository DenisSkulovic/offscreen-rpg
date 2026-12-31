// The process's life around its one role: telemetry first, then the role on its work source until
// a shutdown, then the flush and the exit. Until telemetry has started, nothing that loads Pino,
// PostgreSQL, Redis or the Temporal SDK may be imported here (WRK-33): the rest is type imports.
import type { Server } from 'node:http';
import type { Logger } from '@offscreen/observability';
import { readTelemetryConfig } from '@offscreen/observability/config';
import type { startTelemetry } from '@offscreen/observability/startup';
import { ConfigurationError } from '../config/env.errors.js';
import type { HostSettings } from '../config/env.schema.js';
import type { HealthProbes, HealthServer } from './health.server.js';
import { CannotReachError, type StartupPart } from './startup.errors.js';
import type { StopState } from './stop.state.js';
import type {
  HostComposition,
  HostedRole,
  RoleDefinition,
  RoleLog,
  WorkerSetup,
  WorkSource,
} from './worker-host.types.js';
import {
  isExportedScope,
  toFailureFields,
  toRoleDiagnostic,
} from './worker-record.rules.js';

type Environment = Record<string, string | undefined>;
type StartTelemetry = typeof startTelemetry;

/** How far the process is in its life, as readiness asks it. */
interface Phase {
  readonly isStarted: () => boolean;
  readonly isStopping: () => boolean;
}

export class WorkerHostService {
  constructor(
    private readonly startTelemetry: StartTelemetry,
    private readonly health: Pick<HealthServer, 'listen'>,
    private readonly load: () => Promise<HostComposition>,
    private readonly exit: (code: number) => void,
  ) {}

  /** Runs the role between telemetry's start and its flush, and exits only after both. */
  async startProcess(env: Environment, stop: StopState): Promise<void> {
    // Filled once the role is known; until then no span of a role exists.
    const roleScopes = new Set<string>();
    const opened = this.openTelemetry(env, roleScopes);
    if (opened === undefined) {
      this.exit(1);
      return;
    }
    let succeeded = false;
    try {
      const composition = await this.load();
      const logger = composition.createWorkerLogger(opened.level);
      const read = () => this.readSettings(composition, env, roleScopes);
      succeeded = await this.serveRole(logger, read, stop);
    } catch {
      // The role's own failures are recorded; this one has arbitrary text and maybe no logger.
      console.error('Worker host could not start');
    } finally {
      await opened.telemetry.shutdown();
    }
    // Always: a connection left open would keep the process alive.
    this.exit(succeeded ? 0 : 1);
  }

  /** Undefined after a refusal. Both refusals precede the logger, so they are printed locally. */
  private openTelemetry(env: Environment, roleScopes: ReadonlySet<string>) {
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
        admitSpan: (span) =>
          isExportedScope(span.instrumentationScope.name, roleScopes),
      });
      return { level: config.level, telemetry };
    } catch {
      // The SDK's own errors are arbitrary text.
      console.error('Worker telemetry could not start');
      return undefined;
    }
  }

  private readSettings(
    composition: HostComposition,
    env: Environment,
    roleScopes: Set<string>,
  ): WorkerSetup {
    const setup = composition.readSettings(env);
    for (const scope of setup.role.traceScopes) {
      roleScopes.add(scope);
    }
    return setup;
  }

  /**
   * Whether the role ran to a clean stop, or a signal ended its start. Log records are exported:
   * the host's own hold only fixed text and the names of what failed a start, nothing from an
   * error. The role is also given the logger, for its records and what its packages log, which they
   * keep free of content themselves (WRK-35, WRK-90).
   */
  private async serveRole(
    logger: Logger,
    read: () => WorkerSetup,
    stop: StopState,
  ): Promise<boolean> {
    logger.info('worker starting');
    try {
      const { host, role: definition } = read();
      const create = () =>
        this.attempt('role', () =>
          definition.compose({
            log: this.roleLog(logger, definition),
            logger,
          }),
        );
      const openSource = (role: HostedRole) =>
        this.attempt(definition.sourcePart, () => role.openSource());
      const limits = { ...host, drainMs: definition.drainMs };
      await this.startRole(create, openSource, limits, stop);
      logger.info('worker stopped');
      return true;
    } catch (error) {
      // stderr is not exported; a configuration refusal names variables only.
      if (error instanceof ConfigurationError) {
        console.error(error.message);
      }
      logger.error(toFailureFields(error), 'worker failed');
      return false;
    }
  }

  /** One step of the start; its failure names `part`, unless it names its cause already. */
  private async attempt<T>(
    part: StartupPart,
    step: () => Promise<T>,
  ): Promise<T> {
    try {
      return await step();
    } catch (error) {
      throw error instanceof ConfigurationError ||
        error instanceof CannotReachError
        ? error
        : new CannotReachError(part, error);
    }
  }

  private roleLog(logger: Logger, { messages }: RoleDefinition): RoleLog {
    return (raw) => {
      const { level, message } = toRoleDiagnostic(messages, raw);
      logger[level](message);
    };
  }

  /**
   * Composes the role, opens its source and serves it. A signal ends the start after the step in
   * hand, and what was opened is closed again. Nothing here bounds that step: the Worker's
   * connection takes about two minutes to give up on an unreachable Temporal.
   */
  private async startRole(
    create: () => Promise<HostedRole>,
    openSource: (role: HostedRole) => Promise<WorkSource>,
    limits: HostSettings & Pick<RoleDefinition, 'drainMs'>,
    stop: StopState,
  ): Promise<void> {
    const role = stop.requested ? undefined : await create();
    if (role === undefined) {
      return;
    }
    const source = stop.requested ? undefined : await openSource(role);
    if (source === undefined || stop.requested) {
      await this.release(role, source, limits.WORKER_SHUTDOWN_CLEANUP_MS);
      return;
    }
    stop.limit(limits.drainMs + limits.WORKER_SHUTDOWN_CANCEL_MS);
    await this.hostRole(source, role, limits, stop);
  }

  /** Serves the role on its source, with its health surface, until a shutdown. */
  private async hostRole(
    source: WorkSource,
    role: HostedRole,
    settings: HostSettings,
    stop: StopState,
  ): Promise<void> {
    let started = false;
    let health: Server | undefined;
    try {
      const probes = this.probes(
        source,
        role,
        settings.HEALTH_READY_TIMEOUT_MS,
        { isStarted: () => started, isStopping: () => stop.requested },
      );
      health = await this.attempt('health port', () =>
        this.health.listen(
          probes,
          settings.HEALTH_HOST,
          settings.HEALTH_PORT,
          settings.HEALTH_READY_TIMEOUT_MS,
        ),
      );
      await Promise.race([
        this.attempt('role start', () => role.start()),
        stop.expired,
      ]);
      // A signal while the role started: no Worker runs, so no unit is taken.
      if (!stop.requested) {
        started = true;
        await this.runUntilStopped(source, stop);
      }
    } finally {
      health?.close();
      try {
        // After an expired stop, units may still hold these resources; the process exits instead.
        if (!stop.timedOut) {
          await this.release(role, source, settings.WORKER_SHUTDOWN_CLEANUP_MS);
        }
      } finally {
        this.finishStop(source, stop);
      }
    }
  }

  private probes(
    source: WorkSource,
    role: HostedRole,
    timeoutMs: number,
    phase: Phase,
  ): HealthProbes {
    return {
      live: () => source.state() !== 'FAILED',
      started: () => phase.isStarted(),
      ready: async () =>
        phase.isStarted() &&
        !phase.isStopping() &&
        source.state() === 'RUNNING' &&
        this.dependenciesReady(source, role, timeoutMs),
    };
  }

  /** The source's service serves, asked within the readiness bound, and the role's check passes. */
  private async dependenciesReady(
    source: WorkSource,
    role: HostedRole,
    timeoutMs: number,
  ): Promise<boolean> {
    if (!(await source.isServing(timeoutMs))) {
      return false;
    }
    await role.checkReady();
    return true;
  }

  private async runUntilStopped(
    source: WorkSource,
    stop: StopState,
  ): Promise<void> {
    const running = source.takeUnits();
    // A source that has stopped by itself cannot be asked to.
    stop.whenRequested(() => {
      if (source.state() === 'RUNNING') {
        source.shutdown();
      }
    });
    await Promise.race([running, stop.expired]);
    if (!stop.requested) {
      throw new Error('The work source stopped without a shutdown');
    }
  }

  /** The role's resources, then the source's connection, given up after `limitMs`. */
  private async release(
    role: HostedRole,
    source: WorkSource | undefined,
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
      await source?.close();
    };
    try {
      await Promise.race([close(), expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  private finishStop(source: WorkSource, stop: StopState): void {
    const tookMs = stop.finish();
    if (tookMs !== undefined) {
      source.recordDrain(tookMs);
    }
  }
}

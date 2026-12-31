// The process's life around its roles: telemetry first, then each role on its work source until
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

/** A role that has been composed, and its source once that is open. */
interface Composed {
  readonly definition: RoleDefinition;
  readonly role: HostedRole;
  source?: WorkSource;
}

type Serving = Required<Composed>;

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

  /** Runs the roles between telemetry's start and its flush, and exits only after both. */
  async startProcess(env: Environment, stop: StopState): Promise<void> {
    // Filled once the roles are known; until then no span of a role exists.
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
      succeeded = await this.serveRoles(logger, read, stop);
    } catch {
      // The roles' own failures are recorded; this one has arbitrary text and maybe no logger.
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
    for (const scope of setup.roles.flatMap((role) => role.traceScopes)) {
      roleScopes.add(scope);
    }
    return setup;
  }

  /**
   * Whether the roles ran to a clean stop, or a signal ended their start. Log records are exported:
   * the host's own hold only fixed text, the name of a role and the names of what failed a start,
   * nothing from an error. A role is also given the logger, for its records and what its packages
   * log, which they keep free of content themselves (WRK-35, WRK-90).
   */
  private async serveRoles(
    logger: Logger,
    read: () => WorkerSetup,
    stop: StopState,
  ): Promise<boolean> {
    logger.info('worker starting');
    try {
      await this.startRoles(logger, read(), stop);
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
    role?: string,
  ): Promise<T> {
    try {
      return await step();
    } catch (error) {
      throw error instanceof ConfigurationError ||
        error instanceof CannotReachError
        ? error
        : new CannotReachError(part, error, role);
    }
  }

  private roleLog(logger: Logger, { name, messages }: RoleDefinition): RoleLog {
    return (raw) => {
      const { level, message } = toRoleDiagnostic(messages, raw);
      logger[level]({ role: name }, message);
    };
  }

  /**
   * Composes the roles, opens their sources and serves them. A signal ends the start after the step
   * in hand, and what was opened is closed again. Nothing here bounds that step: the Worker's
   * connection takes about two minutes to give up on an unreachable Temporal.
   */
  private async startRoles(
    logger: Logger,
    { host, roles }: WorkerSetup,
    stop: StopState,
  ): Promise<void> {
    const composed: Composed[] = [];
    let serving: Serving[];
    try {
      await this.composeRoles(logger, roles, composed, stop);
      serving = await this.openSources(composed, stop);
    } catch (error) {
      // The record names what failed the start, not a cleanup that failed after it.
      await this.release(composed, host.WORKER_SHUTDOWN_CLEANUP_MS).catch(
        () => undefined,
      );
      throw error;
    }
    if (stop.requested) {
      await this.release(composed, host.WORKER_SHUTDOWN_CLEANUP_MS);
      return;
    }
    const drainMs = Math.max(...roles.map((role) => role.drainMs));
    stop.limit(drainMs + host.WORKER_SHUTDOWN_CANCEL_MS);
    await this.hostRoles(logger, serving, host, stop);
  }

  /** Adds each role to `composed`, so that a failure leaves the earlier ones to be closed. */
  private async composeRoles(
    logger: Logger,
    definitions: readonly RoleDefinition[],
    composed: Composed[],
    stop: StopState,
  ): Promise<void> {
    for (const definition of definitions) {
      if (stop.requested) {
        break;
      }
      const reports = { log: this.roleLog(logger, definition), logger };
      const role = await this.attempt(
        'role',
        () => definition.compose(reports),
        definition.name,
      );
      composed.push({ definition, role });
    }
  }

  private async openSources(
    composed: readonly Composed[],
    stop: StopState,
  ): Promise<Serving[]> {
    const serving: Serving[] = [];
    for (const entry of composed) {
      if (stop.requested) {
        break;
      }
      entry.source = await this.attempt(
        entry.definition.sourcePart,
        () => entry.role.openSource(),
        entry.definition.name,
      );
      serving.push({ ...entry, source: entry.source });
    }
    return serving;
  }

  /** Serves the roles on their sources, with the health surface, until a shutdown. */
  private async hostRoles(
    logger: Logger,
    serving: readonly Serving[],
    settings: HostSettings,
    stop: StopState,
  ): Promise<void> {
    let started = false;
    let health: Server | undefined;
    try {
      const probes = this.probes(serving, settings.HEALTH_READY_TIMEOUT_MS, {
        isStarted: () => started,
        isStopping: () => stop.requested,
      });
      health = await this.attempt('health port', () =>
        this.health.listen(
          probes,
          settings.HEALTH_HOST,
          settings.HEALTH_PORT,
          settings.HEALTH_READY_TIMEOUT_MS,
        ),
      );
      await Promise.race([this.startAll(serving, stop), stop.expired]);
      // A signal while the roles started: no source runs, so no unit is taken.
      if (!stop.requested) {
        started = true;
        await this.runUntilStopped(logger, serving, stop);
      }
    } finally {
      health?.close();
      try {
        // After an expired stop, units may still hold these resources; the process exits instead.
        if (!stop.timedOut) {
          await this.release(serving, settings.WORKER_SHUTDOWN_CLEANUP_MS);
        }
      } finally {
        this.finishStop(serving, stop);
      }
    }
  }

  private async startAll(
    serving: readonly Serving[],
    stop: StopState,
  ): Promise<void> {
    for (const { definition, role } of serving) {
      if (stop.requested) {
        return;
      }
      await this.attempt('role start', () => role.start(), definition.name);
    }
  }

  /** Live for as long as the surface is open: a failed source leaves the others to drain (WRK-28). */
  private probes(
    serving: readonly Serving[],
    timeoutMs: number,
    phase: Phase,
  ): HealthProbes {
    return {
      live: () => true,
      started: () => phase.isStarted(),
      ready: async () =>
        phase.isStarted() &&
        !phase.isStopping() &&
        serving.every(({ source }) => source.state() === 'RUNNING') &&
        this.dependenciesReady(serving, timeoutMs),
    };
  }

  /** Each source's service serves, asked within the readiness bound, and each role's check passes. */
  private async dependenciesReady(
    serving: readonly Serving[],
    timeoutMs: number,
  ): Promise<boolean> {
    const ready = await Promise.all(
      serving.map(async ({ role, source }) => {
        if (!(await source.isServing(timeoutMs))) {
          return false;
        }
        await role.checkReady();
        return true;
      }),
    );
    return ready.every(Boolean);
  }

  /** Takes units from every source until a signal, or the failure of one, has drained them all. */
  private async runUntilStopped(
    logger: Logger,
    serving: readonly Serving[],
    stop: StopState,
  ): Promise<void> {
    const taking = serving.map((entry) =>
      this.takeUntilStopped(logger, entry, stop),
    );
    stop.whenRequested(() => {
      // A source that has stopped by itself cannot be asked to.
      for (const { source } of serving) {
        if (source.state() === 'RUNNING') {
          source.shutdown();
        }
      }
    });
    const ended = await Promise.race([
      Promise.allSettled(taking),
      stop.expired,
    ]);
    this.throwFirstFailure(ended);
  }

  /** A source that stops without a signal has failed for good, and the others drain (WRK-25). */
  private async takeUntilStopped(
    logger: Logger,
    { definition, source }: Serving,
    stop: StopState,
  ): Promise<void> {
    try {
      await source.takeUnits();
      if (!stop.requested) {
        throw new Error('The work source stopped without a shutdown');
      }
    } catch (error) {
      logger.error({ role: definition.name }, 'work source failed');
      stop.request();
      throw error;
    }
  }

  /** Each role's resources, then its source's connection, side by side, given up after `limitMs`. */
  private async release(
    composed: readonly Composed[],
    limitMs: number,
  ): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('The cleanup did not end in time'));
      }, limitMs);
    });
    const close = Promise.allSettled(
      composed.map(async ({ role, source }) => {
        await role.close();
        await source?.close();
      }),
    );
    try {
      this.throwFirstFailure(await Promise.race([close, expired]));
    } finally {
      clearTimeout(timer);
    }
  }

  private throwFirstFailure(
    results: readonly PromiseSettledResult<unknown>[],
  ): void {
    const failed = results.find((result) => result.status === 'rejected');
    if (failed !== undefined) {
      throw failed.reason;
    }
  }

  private finishStop(serving: readonly Serving[], stop: StopState): void {
    const tookMs = stop.finish();
    if (tookMs !== undefined) {
      for (const { source } of serving) {
        source.recordDrain(tookMs);
      }
    }
  }
}

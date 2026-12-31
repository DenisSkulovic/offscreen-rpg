// What the host takes from outside itself, the role above all. It is loaded only once telemetry has
// started, so this file imports types alone.
import type { Logger } from '@offscreen/observability';
import type { HostSettings } from '../config/env.schema.js';
import type { StartupPart } from './startup.errors.js';

/** Where a role reports a diagnostic of its own. */
export type RoleLog = (message: string, error?: unknown) => void;

/** Where a role reports: its own trouble, and the records that it and its packages write. */
export interface RoleReports {
  readonly log: RoleLog;
  readonly logger: Logger;
}

/**
 * What the host needs of a source of work to host its life, whatever the transport. How units are
 * claimed, settled and retried is the source's own (WRK-4).
 */
export interface WorkSource {
  /** Takes units until it stops: settles once a shutdown has drained it, and rejects if it fails. */
  takeUnits(): Promise<void>;
  /** Asks it to take nothing new and to drain. */
  shutdown(): void;
  /** `RUNNING` while it takes units, `FAILED` once it has failed for good. */
  state(): string;
  /** Whether the service that hands out the units answers, asked within `timeoutMs`. */
  isServing(timeoutMs: number): Promise<boolean>;
  recordDrain(ms: number): void;
  close(): Promise<void>;
}

/** A composed role. */
export interface HostedRole {
  /** Opens its source, which takes no unit yet. */
  openSource: () => Promise<WorkSource>;
  start: () => Promise<void>;
  checkReady: () => Promise<void> | void;
  close: () => Promise<void>;
}

/** What a role gives the host, its settings read and nothing yet opened (WRK-86). */
export interface RoleDefinition {
  /** How records and metrics name it. */
  readonly name: string;
  /** How long its source may take to drain; longer than its longest unit (WRK-20). */
  readonly drainMs: number;
  /** The messages of the role's own trouble that are written as they are, each with its level. */
  readonly messages: ReadonlyMap<string, 'info' | 'error'>;
  /** The scopes of the role's content-free spans. */
  readonly traceScopes: readonly string[];
  /** What the record of a start names when the source cannot be opened (WRK-79). */
  readonly sourcePart: StartupPart;
  compose(reports: RoleReports): Promise<HostedRole>;
}

/** The wiring loaded once telemetry has started. */
export interface HostComposition {
  createWorkerLogger(level: string): Logger;
  /** The host's settings and the roles that they name, all refused together (WRK-2). */
  readSettings(env: Record<string, string | undefined>): WorkerSetup;
}

export interface WorkerSetup {
  readonly host: HostSettings;
  readonly roles: readonly RoleDefinition[];
}

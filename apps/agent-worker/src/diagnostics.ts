/**
 * Static allowlisted diagnostics. Every emitted field is either a fixed
 * member of a closed set, a validated bounded identifier or a number. Raw
 * error text, SDK metadata, payloads and environment values never pass.
 */
import { randomUUID } from 'node:crypto';
import type { Logger } from '@temporalio/common';
import type { SyntheticObserver } from './models/synthetic.js';

/** Safe classified refusal. The message is the static code and nothing else. */
export class Refusal extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'Refusal';
    this.code = code;
  }
}

export const EVENTS: ReadonlySet<string> = new Set([
  'startup',
  'ready',
  'draining',
  'stopped',
  'failed',
  'model.started',
  'model.completed',
  'model.failed',
  'sdk-log',
]);

const CODE = /^[a-z][a-z0-9-]{0,63}$/;
const SAFE_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const STATES: ReadonlySet<string> = new Set(['starting', 'serving', 'draining', 'stopped', 'failed']);
const LEVELS: ReadonlySet<string> = new Set(['warn', 'error']);

const ERROR_NAMES: Readonly<Record<string, string>> = Object.freeze({
  GracefulShutdownPeriodExpiredError: 'force-deadline-expired',
  AbortError: 'aborted',
  TimeoutError: 'timeout',
});

/** Static classification of any thrown value. Never reads message text. */
export function classify(error: unknown, fallback = 'unclassified'): string {
  if (error instanceof Refusal) return CODE.test(error.code) ? error.code : fallback;
  if (typeof error === 'object' && error !== null) {
    const name: unknown = (error as { name?: unknown }).name;
    if (typeof name === 'string' && Object.hasOwn(ERROR_NAMES, name)) return ERROR_NAMES[name] as string;
  }
  return fallback;
}

export function safeId(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  return typeof value === 'string' && SAFE_ID.test(value) ? value : 'invalid-id';
}

export interface DiagnosticFields {
  readonly code?: string;
  readonly state?: string;
  readonly level?: string;
  readonly workflowId?: string | null;
  readonly runId?: string | null;
  readonly activityId?: string | null;
  readonly attempt?: number | null;
}

export interface Diagnostics {
  readonly generation: string;
  emit(event: string, fields?: DiagnosticFields): void;
}

export interface DiagnosticsOptions {
  readonly write: (line: string) => void;
  readonly generation?: string;
  readonly clock?: () => bigint;
}

export function createDiagnostics(options: DiagnosticsOptions): Diagnostics {
  const generation = options.generation ?? randomUUID();
  const clock = options.clock ?? (() => process.hrtime.bigint());
  return {
    generation,
    emit(event, fields = {}) {
      const record: Record<string, string | number> = {
        event: EVENTS.has(event) ? event : 'failed',
        generation,
        ts: clock().toString(10),
      };
      if (fields.code !== undefined) record.code = CODE.test(fields.code) ? fields.code : 'unclassified';
      if (fields.state !== undefined && STATES.has(fields.state)) record.state = fields.state;
      if (fields.level !== undefined && LEVELS.has(fields.level)) record.level = fields.level;
      for (const key of ['workflowId', 'runId', 'activityId'] as const) {
        const id = safeId(fields[key]);
        if (id !== undefined) record[key] = id;
      }
      const attempt = fields.attempt;
      if (typeof attempt === 'number' && Number.isInteger(attempt) && attempt >= 0 && attempt <= 1000) {
        record.attempt = attempt;
      }
      try {
        options.write(`${JSON.stringify(record)}\n`);
      } catch {
        // Diagnostics must never change process behavior.
      }
    },
  };
}

/** SDK logger sink: drops every message and all metadata, keeps only a level marker. */
export function createSdkLogger(diagnostics: Diagnostics): Logger {
  const mark = (level: string) => (): void => diagnostics.emit('sdk-log', { level });
  const drop = (): void => undefined;
  return {
    log: (level: string) => {
      if (level === 'WARN') diagnostics.emit('sdk-log', { level: 'warn' });
      else if (level === 'ERROR') diagnostics.emit('sdk-log', { level: 'error' });
    },
    trace: drop,
    debug: drop,
    info: drop,
    warn: mark('warn'),
    error: mark('error'),
  };
}

/** Maps the 02 synthetic-model observation (already bounded) to model.* events. */
export function createModelObserver(diagnostics: Diagnostics): SyntheticObserver {
  return (observation) => {
    diagnostics.emit(`model.${observation.phase}`, {
      workflowId: observation.workflowId,
      runId: observation.runId,
      activityId: observation.activityId,
      attempt: observation.attempt,
    });
  };
}

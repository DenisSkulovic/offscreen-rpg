/**
 * Static allowlisted diagnostics for the inactive worker scaffold. Every emitted
 * field is either a fixed member of a closed set or a validated bounded identifier.
 * Raw error text, SDK metadata, payloads and environment values never pass.
 */
import { randomUUID } from 'node:crypto';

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
  'initialized',
  'draining',
  'stopped',
  'failed',
]);

const CODE = /^[a-z][a-z0-9-]{0,63}$/;
const STATES: ReadonlySet<string> = new Set(['starting', 'serving', 'draining', 'stopped', 'failed']);

const ERROR_NAMES: Readonly<Record<string, string>> = Object.freeze({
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

export interface DiagnosticFields {
  readonly code?: string;
  readonly state?: string;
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
      const record: Record<string, string> = {
        event: EVENTS.has(event) ? event : 'failed',
        generation,
        ts: clock().toString(10),
      };
      if (fields.code !== undefined) record.code = CODE.test(fields.code) ? fields.code : 'unclassified';
      if (fields.state !== undefined && STATES.has(fields.state)) record.state = fields.state;
      try {
        options.write(`${JSON.stringify(record)}\n`);
      } catch {
        // Diagnostics must never change process behavior.
      }
    },
  };
}
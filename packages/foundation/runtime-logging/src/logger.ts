import { types } from 'node:util';
import pino from 'pino';
import type { EmitPayloadFor, RuntimeEventCatalog } from './event.js';
import {
  buildRecord,
  resolveLoggerOptions,
  type ValidatedLogRecord,
} from './admission.js';
import {
  createPinoDestination,
  defaultStderrSink,
  type RuntimeLogSink,
} from './destination.js';

export type { LogLevel } from './event.js';
export type { RuntimeLogSink } from './destination.js';

export type RuntimeLogger<C extends RuntimeEventCatalog> = Readonly<{
  emit<E extends keyof C & string>(
    event: E,
    fields: EmitPayloadFor<C, E>,
  ): void;
}>;

function isPlainFieldObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (types.isProxy(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }
  return true;
}

function createPinoEngine(sink: RuntimeLogSink): pino.Logger {
  return pino(
    {
      level: 'info',
      base: null,
      timestamp: false,
      messageKey: 'message',
      formatters: {
        level: (label) => ({ level: label }),
      },
    },
    createPinoDestination(sink),
  );
}

function emitRecord(engine: pino.Logger, record: ValidatedLogRecord): void {
  const payload: Record<string, unknown> = {
    timestamp: record.timestamp,
    eventVersion: record.eventVersion,
    service: record.service,
    event: record.event,
  };
  if (record.correlation !== undefined) {
    payload.correlation = record.correlation;
  }
  if (record.errorKind !== undefined) {
    payload.errorKind = record.errorKind;
  }
  if (record.level === 'info') {
    engine.info(payload, record.message);
    return;
  }
  if (record.level === 'warn') {
    engine.warn(payload, record.message);
    return;
  }
  engine.error(payload, record.message);
}

export function createRuntimeLogger<const C extends RuntimeEventCatalog>(
  options: {
    readonly service: string;
    readonly events: C;
    readonly sink?: RuntimeLogSink;
  },
): RuntimeLogger<C> {
  const resolved = resolveLoggerOptions(options, defaultStderrSink);
  const engine = resolved !== undefined ? createPinoEngine(resolved.sink) : undefined;
  const emit = <E extends keyof C & string>(
    event: E,
    fields: EmitPayloadFor<C, E>,
  ): void => {
    try {
      if (resolved === undefined || engine === undefined) {
        return;
      }
      const definition = resolved.events.get(event);
      if (definition === undefined) {
        return;
      }
      if (!isPlainFieldObject(fields as object)) {
        return;
      }
      const record = buildRecord(
        resolved.service,
        event,
        definition,
        fields as Record<string, unknown>,
      );
      if (record === undefined) {
        return;
      }
      emitRecord(engine, record);
    } catch {
      /* non-throwing boundary */
    }
  };
  return { emit };
}

export function defineRuntimeEvents<const C extends RuntimeEventCatalog>(
  events: C,
): C {
  return events;
}
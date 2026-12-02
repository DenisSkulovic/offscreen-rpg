import { types } from 'node:util';
import type {
  EmitPayload,
  EmitPayloadFor,
  LogLevel,
  RuntimeEventCatalog,
  RuntimeEventDefinition,
} from './event.js';

export type { LogLevel } from './event.js';

export type RuntimeLogSink = (line: string) => void | boolean;

const EVENT_VERSION = 1;
const MAX_EVENT_NAME_LENGTH = 96;
const MAX_MESSAGE_UTF8_BYTES = 256;
const MAX_FIELD_COUNT = 8;
const MAX_ENUM_UTF8_BYTES = 64;
const MAX_RECORD_UTF8_BYTES = 4096;
const SERVICE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const EVENT_NAME_PATTERN = /^[A-Za-z0-9._-]{1,96}$/;

type StoredFieldSpec = Readonly<{
  readonly values: readonly string[];
  readonly required: boolean;
  readonly promote?: 'errorKind';
}>;

type StoredEventDefinition = Readonly<{
  readonly level: LogLevel;
  readonly message: string;
  readonly fields: ReadonlyMap<string, StoredFieldSpec>;
}>;

export type RuntimeLogger<C extends RuntimeEventCatalog> = Readonly<{
  emit<E extends keyof C & string>(
    event: E,
    fields: EmitPayloadFor<C, E>,
  ): void;
}>;

let defaultSinkConfigured = false;
let dropUntilStderrDrain = false;

function utf8ByteLength(value: string, limit: number): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = index + 1 < value.length ? value.charCodeAt(index + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return limit + 1;
      }
      bytes += 4;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return limit + 1;
    } else {
      bytes += 3;
    }
    if (bytes > limit) {
      return bytes;
    }
  }
  return bytes;
}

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

function installDefaultStderrHandlers(): void {
  if (defaultSinkConfigured) {
    return;
  }
  defaultSinkConfigured = true;
  process.stderr.on('error', () => {
    /* confined to the default sink */
  });
  process.stderr.on('drain', () => {
    dropUntilStderrDrain = false;
  });
}

function defaultStderrSink(line: string): void {
  installDefaultStderrHandlers();
  if (dropUntilStderrDrain) {
    return;
  }
  try {
    const accepted = process.stderr.write(`${line}\n`);
    if (accepted === false) {
      dropUntilStderrDrain = true;
    }
  } catch {
    /* diagnostics must not recurse */
  }
}

function validateService(service: string): boolean {
  return SERVICE_PATTERN.test(service) && utf8ByteLength(service, 32) <= 32;
}

function validateEventName(event: string): boolean {
  return (
    event.length <= MAX_EVENT_NAME_LENGTH && EVENT_NAME_PATTERN.test(event)
  );
}

function validateAndCopyEvents(
  catalog: RuntimeEventCatalog,
): Map<string, StoredEventDefinition> | undefined {
  const stored = new Map<string, StoredEventDefinition>();
  const names = Object.keys(catalog);
  for (const eventName of names) {
    if (!validateEventName(eventName)) {
      return undefined;
    }
    const definition = catalog[eventName];
    if (definition === null || typeof definition !== 'object') {
      return undefined;
    }
    if (!isPlainFieldObject(definition as object)) {
      return undefined;
    }
    const level = (definition as RuntimeEventDefinition).level;
    if (level !== 'info' && level !== 'warn' && level !== 'error') {
      return undefined;
    }
    const message = (definition as RuntimeEventDefinition).message;
    if (typeof message !== 'string') {
      return undefined;
    }
    if (utf8ByteLength(message, MAX_MESSAGE_UTF8_BYTES) > MAX_MESSAGE_UTF8_BYTES) {
      return undefined;
    }
    const rawFields = (definition as RuntimeEventDefinition).fields;
    const fieldMap = new Map<string, StoredFieldSpec>();
    if (rawFields !== undefined) {
      if (!isPlainFieldObject(rawFields as object)) {
        return undefined;
      }
      const fieldNames = Object.keys(rawFields);
      if (fieldNames.length > MAX_FIELD_COUNT) {
        return undefined;
      }
      for (const fieldName of fieldNames) {
        if (typeof fieldName !== 'string' || fieldName.length === 0) {
          return undefined;
        }
        const spec = rawFields[fieldName];
        if (spec === null || typeof spec !== 'object' || types.isProxy(spec)) {
          return undefined;
        }
        if (!isPlainFieldObject(spec as object)) {
          return undefined;
        }
        const values = (spec as { values?: unknown }).values;
        if (!Array.isArray(values) || values.length === 0) {
          return undefined;
        }
        const copiedValues: string[] = [];
        for (const item of values) {
          if (typeof item !== 'string') {
            return undefined;
          }
          if (utf8ByteLength(item, MAX_ENUM_UTF8_BYTES) > MAX_ENUM_UTF8_BYTES) {
            return undefined;
          }
          copiedValues.push(item);
        }
        const promote = (spec as { promote?: unknown }).promote;
        if (promote !== undefined && promote !== 'errorKind') {
          return undefined;
        }
        fieldMap.set(fieldName, {
          values: Object.freeze(copiedValues.slice()),
          required: (spec as { required?: boolean }).required === true,
          ...(promote === 'errorKind' ? { promote: 'errorKind' as const } : {}),
        });
      }
    }
    stored.set(eventName, {
      level,
      message,
      fields: fieldMap,
    });
  }
  return stored;
}

function captureStringField(
  object: Record<string, unknown>,
  key: string,
): string | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined) {
    return undefined;
  }
  if ('get' in descriptor && descriptor.get !== undefined) {
    return undefined;
  }
  const value = descriptor.value;
  if (typeof value !== 'string') {
    return undefined;
  }
  return value;
}

function buildRecord(
  service: string,
  eventName: string,
  definition: StoredEventDefinition,
  input: Record<string, unknown>,
): string | undefined {
  const correlation: Record<string, string> = {};
  let errorKind: string | undefined;

  for (const [fieldName, spec] of definition.fields) {
    const value = captureStringField(input, fieldName);
    if (value === undefined) {
      if (spec.required) {
        return undefined;
      }
      continue;
    }
    if (utf8ByteLength(value, MAX_ENUM_UTF8_BYTES) > MAX_ENUM_UTF8_BYTES) {
      return undefined;
    }
    if (!spec.values.includes(value)) {
      return undefined;
    }
    if (spec.promote === 'errorKind') {
      errorKind = value;
      continue;
    }
    correlation[fieldName] = value;
  }

  const inputKeys = Object.keys(input);
  for (const key of inputKeys) {
    if (!definition.fields.has(key)) {
      return undefined;
    }
  }

  const record: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    eventVersion: EVENT_VERSION,
    service,
    level: definition.level,
    event: eventName,
    message: definition.message,
  };
  if (Object.keys(correlation).length > 0) {
    record.correlation = correlation;
  }
  if (errorKind !== undefined) {
    record.errorKind = errorKind;
  }

  let line: string;
  try {
    line = JSON.stringify(record);
  } catch {
    return undefined;
  }
  if (utf8ByteLength(line, MAX_RECORD_UTF8_BYTES - 1) + 1 > MAX_RECORD_UTF8_BYTES) {
    return undefined;
  }
  return line;
}

function invokeSink(sink: RuntimeLogSink, line: string): void {
  try {
    sink(line);
  } catch {
    /* boundary holds */
  }
}

export function createRuntimeLogger<const C extends RuntimeEventCatalog>(options: {
  readonly service: string;
  readonly events: C;
  readonly sink?: RuntimeLogSink;
}): RuntimeLogger<C> {
  const sink = options.sink ?? defaultStderrSink;
  const service = options.service;
  const events = validateAndCopyEvents(options.events);
  const emit = <E extends keyof C & string>(
    event: E,
    fields: EmitPayloadFor<C, E>,
  ): void => {
    try {
      if (events === undefined || !validateService(service)) {
        return;
      }
      const definition = events.get(event);
      if (definition === undefined) {
        return;
      }
      if (!isPlainFieldObject(fields as object)) {
        return;
      }
      const line = buildRecord(
        service,
        event,
        definition,
        fields as Record<string, unknown>,
      );
      if (line === undefined) {
        return;
      }
      invokeSink(sink, line);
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
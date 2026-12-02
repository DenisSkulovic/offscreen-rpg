import { types } from 'node:util';
import pino from 'pino';
import { RUNTIME_ERROR_KINDS } from './error.js';
import type {
  EmitPayloadFor,
  LogLevel,
  RuntimeEventCatalog,
} from './event.js';

export type { LogLevel } from './event.js';

export type RuntimeLogSink = (line: string) => void | boolean;

const EVENT_VERSION = 1;
const MAX_CATALOG_EVENTS = 128;
const MAX_ENUM_VALUES = 64;
const MAX_EVENT_NAME_LENGTH = 96;
const MAX_MESSAGE_UTF8_BYTES = 256;
const MAX_FIELD_COUNT = 8;
const MAX_ENUM_UTF8_BYTES = 64;
const MAX_RECORD_UTF8_BYTES = 4096;
const SERVICE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const EVENT_NAME_PATTERN = /^[A-Za-z0-9._-]{1,96}$/;
const FIELD_NAME_PATTERN = /^[a-z][A-Za-z0-9_]{0,63}$/;
const PROTOTYPE_SENSITIVE_NAMES = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);
const RUNTIME_ERROR_KIND_SET = new Set<string>(RUNTIME_ERROR_KINDS);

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

type ValidatedLogRecord = Readonly<{
  readonly timestamp: string;
  readonly eventVersion: number;
  readonly service: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly message: string;
  readonly correlation?: Readonly<Record<string, string>>;
  readonly errorKind?: string;
}>;

export type RuntimeLogger<C extends RuntimeEventCatalog> = Readonly<{
  emit<E extends keyof C & string>(
    event: E,
    fields: EmitPayloadFor<C, E>,
  ): void;
}>;

let defaultSinkConfigured = false;
let dropUntilStderrDrain = false;
let defaultStderrDisabled = false;

function exceedsUtf8Limit(value: string, limit: number): boolean {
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
        return true;
      }
      bytes += 4;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    } else {
      bytes += 3;
    }
    if (bytes > limit) {
      return true;
    }
  }
  return false;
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

function ownEnumerableDataKeys(object: object): string[] | undefined {
  const keys = Object.getOwnPropertyNames(object);
  const accepted: string[] = [];
  for (const key of keys) {
    if (typeof key !== 'string') {
      return undefined;
    }
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor === undefined) {
      return undefined;
    }
    if (!descriptor.enumerable) {
      return undefined;
    }
    if (descriptor.get !== undefined || descriptor.set !== undefined) {
      return undefined;
    }
    accepted.push(key);
  }
  return accepted;
}

function isValidFieldName(name: string): boolean {
  return (
    FIELD_NAME_PATTERN.test(name) && !PROTOTYPE_SENSITIVE_NAMES.has(name)
  );
}

function installDefaultStderrHandlers(): void {
  if (defaultSinkConfigured) {
    return;
  }
  defaultSinkConfigured = true;
  process.stderr.on('error', () => {
    defaultStderrDisabled = true;
  });
  process.stderr.on('drain', () => {
    dropUntilStderrDrain = false;
  });
}

function defaultStderrSink(line: string): void {
  installDefaultStderrHandlers();
  if (defaultStderrDisabled || dropUntilStderrDrain) {
    return;
  }
  try {
    const accepted = process.stderr.write(line);
    if (accepted === false) {
      dropUntilStderrDrain = true;
    }
  } catch {
    defaultStderrDisabled = true;
  }
}

function validateService(service: unknown): service is string {
  return (
    typeof service === 'string' &&
    SERVICE_PATTERN.test(service) &&
    !exceedsUtf8Limit(service, 32)
  );
}

function validateEventName(event: string): boolean {
  return (
    event.length <= MAX_EVENT_NAME_LENGTH && EVENT_NAME_PATTERN.test(event)
  );
}

function copyEnumValues(values: unknown[]): string[] | undefined {
  if (values.length === 0 || values.length > MAX_ENUM_VALUES) {
    return undefined;
  }
  const copied: string[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(values, String(index));
    if (descriptor === undefined) {
      return undefined;
    }
    if (!descriptor.enumerable) {
      return undefined;
    }
    if (descriptor.get !== undefined || descriptor.set !== undefined) {
      return undefined;
    }
    const item = descriptor.value;
    if (typeof item !== 'string') {
      return undefined;
    }
    if (exceedsUtf8Limit(item, MAX_ENUM_UTF8_BYTES)) {
      return undefined;
    }
    copied.push(item);
  }
  return copied;
}

function validateAndCopyEvents(
  catalog: RuntimeEventCatalog,
): Map<string, StoredEventDefinition> | undefined {
  if (!isPlainFieldObject(catalog as object)) {
    return undefined;
  }
  const eventNames = ownEnumerableDataKeys(catalog);
  if (eventNames === undefined) {
    return undefined;
  }
  if (eventNames.length > MAX_CATALOG_EVENTS) {
    return undefined;
  }
  const stored = new Map<string, StoredEventDefinition>();
  for (const eventName of eventNames) {
    if (!validateEventName(eventName)) {
      return undefined;
    }
    const definitionDescriptor = Object.getOwnPropertyDescriptor(
      catalog,
      eventName,
    );
    if (definitionDescriptor === undefined) {
      return undefined;
    }
    if (
      !definitionDescriptor.enumerable ||
      definitionDescriptor.get !== undefined ||
      definitionDescriptor.set !== undefined
    ) {
      return undefined;
    }
    const definition = definitionDescriptor.value;
    if (definition === null || typeof definition !== 'object') {
      return undefined;
    }
    if (!isPlainFieldObject(definition as object)) {
      return undefined;
    }
    const definitionKeys = ownEnumerableDataKeys(definition as object);
    if (definitionKeys === undefined) {
      return undefined;
    }
    const levelDescriptor = Object.getOwnPropertyDescriptor(definition, 'level');
    if (
      levelDescriptor === undefined ||
      !levelDescriptor.enumerable ||
      levelDescriptor.get !== undefined
    ) {
      return undefined;
    }
    const level = levelDescriptor.value;
    if (level !== 'info' && level !== 'warn' && level !== 'error') {
      return undefined;
    }
    const messageDescriptor = Object.getOwnPropertyDescriptor(
      definition,
      'message',
    );
    if (
      messageDescriptor === undefined ||
      !messageDescriptor.enumerable ||
      messageDescriptor.get !== undefined
    ) {
      return undefined;
    }
    const message = messageDescriptor.value;
    if (typeof message !== 'string') {
      return undefined;
    }
    if (exceedsUtf8Limit(message, MAX_MESSAGE_UTF8_BYTES)) {
      return undefined;
    }
    const rawFieldsDescriptor = Object.getOwnPropertyDescriptor(
      definition,
      'fields',
    );
    const fieldMap = new Map<string, StoredFieldSpec>();
    if (rawFieldsDescriptor !== undefined) {
      if (
        !rawFieldsDescriptor.enumerable ||
        rawFieldsDescriptor.get !== undefined
      ) {
        return undefined;
      }
      const rawFields = rawFieldsDescriptor.value;
      if (rawFields === undefined) {
        /* optional omission */
      } else if (!isPlainFieldObject(rawFields as object)) {
        return undefined;
      } else {
        const fieldNames = ownEnumerableDataKeys(rawFields as object);
        if (fieldNames === undefined) {
          return undefined;
        }
        if (fieldNames.length > MAX_FIELD_COUNT) {
          return undefined;
        }
        for (const fieldName of fieldNames) {
          if (!isValidFieldName(fieldName)) {
            return undefined;
          }
          const specDescriptor = Object.getOwnPropertyDescriptor(
            rawFields,
            fieldName,
          );
          if (
            specDescriptor === undefined ||
            !specDescriptor.enumerable ||
            specDescriptor.get !== undefined ||
            specDescriptor.set !== undefined
          ) {
            return undefined;
          }
          const spec = specDescriptor.value;
          if (spec === null || typeof spec !== 'object' || types.isProxy(spec)) {
            return undefined;
          }
          if (!isPlainFieldObject(spec as object)) {
            return undefined;
          }
          const valuesDescriptor = Object.getOwnPropertyDescriptor(spec, 'values');
          if (
            valuesDescriptor === undefined ||
            !valuesDescriptor.enumerable ||
            valuesDescriptor.get !== undefined
          ) {
            return undefined;
          }
          const rawValues = valuesDescriptor.value;
          if (!Array.isArray(rawValues) || types.isProxy(rawValues)) {
            return undefined;
          }
          const copiedValues = copyEnumValues(rawValues);
          if (copiedValues === undefined) {
            return undefined;
          }
          const requiredDescriptor = Object.getOwnPropertyDescriptor(
            spec,
            'required',
          );
          let required = false;
          if (requiredDescriptor !== undefined) {
            if (
              !requiredDescriptor.enumerable ||
              requiredDescriptor.get !== undefined
            ) {
              return undefined;
            }
            required = requiredDescriptor.value === true;
          }
          const promoteDescriptor = Object.getOwnPropertyDescriptor(
            spec,
            'promote',
          );
          let promote: 'errorKind' | undefined;
          if (promoteDescriptor !== undefined) {
            if (
              !promoteDescriptor.enumerable ||
              promoteDescriptor.get !== undefined
            ) {
              return undefined;
            }
            const promoteValue = promoteDescriptor.value;
            if (promoteValue !== undefined && promoteValue !== 'errorKind') {
              return undefined;
            }
            if (promoteValue === 'errorKind') {
              promote = 'errorKind';
            }
          }
          if (promote === 'errorKind') {
            for (const item of copiedValues) {
              if (!RUNTIME_ERROR_KIND_SET.has(item)) {
                return undefined;
              }
            }
          }
          fieldMap.set(fieldName, {
            values: Object.freeze(copiedValues.slice()),
            required,
            ...(promote === 'errorKind' ? { promote: 'errorKind' as const } : {}),
          });
        }
      }
    }
    for (const key of definitionKeys) {
      if (key !== 'level' && key !== 'message' && key !== 'fields') {
        return undefined;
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

type FieldCapture = 'absent' | 'invalid' | string;

function captureStringField(
  object: Record<string, unknown>,
  key: string,
): FieldCapture {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined) {
    return 'absent';
  }
  if (!descriptor.enumerable) {
    return 'invalid';
  }
  if ('get' in descriptor && descriptor.get !== undefined) {
    return 'invalid';
  }
  const value = descriptor.value;
  if (typeof value !== 'string') {
    return 'invalid';
  }
  return value;
}

function buildRecord(
  service: string,
  eventName: string,
  definition: StoredEventDefinition,
  input: Record<string, unknown>,
): ValidatedLogRecord | undefined {
  const correlation = Object.create(null) as Record<string, string>;
  let errorKind: string | undefined;

  for (const [fieldName, spec] of definition.fields) {
    const captured = captureStringField(input, fieldName);
    if (captured === 'absent') {
      if (spec.required) {
        return undefined;
      }
      continue;
    }
    if (captured === 'invalid') {
      return undefined;
    }
    const value = captured;
    if (exceedsUtf8Limit(value, MAX_ENUM_UTF8_BYTES)) {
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

  const inputKeys = ownEnumerableDataKeys(input);
  if (inputKeys === undefined) {
    return undefined;
  }
  for (const key of inputKeys) {
    if (!definition.fields.has(key)) {
      return undefined;
    }
  }

  const record: ValidatedLogRecord = {
    timestamp: new Date().toISOString(),
    eventVersion: EVENT_VERSION,
    service,
    level: definition.level,
    event: eventName,
    message: definition.message,
  };
  if (Object.keys(correlation).length > 0) {
    return {
      ...record,
      correlation,
      ...(errorKind !== undefined ? { errorKind } : {}),
    };
  }
  if (errorKind !== undefined) {
    return { ...record, errorKind };
  }
  return record;
}

function forwardLine(sink: RuntimeLogSink, line: string): void {
  try {
    sink(line);
  } catch {
    /* boundary holds */
  }
}

function createPinoEngine(sink: RuntimeLogSink): pino.Logger {
  const destination = {
    write(encoded: string): void {
      const line =
        typeof encoded === 'string'
          ? encoded.endsWith('\n')
            ? encoded
            : `${encoded}\n`
          : `${String(encoded)}\n`;
      if (Buffer.byteLength(line, 'utf8') > MAX_RECORD_UTF8_BYTES) {
        return;
      }
      forwardLine(sink, line);
    },
  };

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
    destination,
  );
}

function emitRecord(engine: pino.Logger, record: ValidatedLogRecord): void {
  const payload: Record<string, unknown> = {
    timestamp: record.timestamp,
    eventVersion: record.eventVersion,
    service: record.service,
    level: record.level,
    event: record.event,
    message: record.message,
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

export function createRuntimeLogger<const C extends RuntimeEventCatalog>(options: {
  readonly service: string;
  readonly events: C;
  readonly sink?: RuntimeLogSink;
}): RuntimeLogger<C> {
  const sink = options.sink ?? defaultStderrSink;
  if (!isPlainFieldObject(options as object)) {
    return { emit() {} };
  }
  const service = options.service;
  const events = validateAndCopyEvents(options.events);
  const engine =
    events !== undefined && validateService(service)
      ? createPinoEngine(sink)
      : undefined;
  const emit = <E extends keyof C & string>(
    event: E,
    fields: EmitPayloadFor<C, E>,
  ): void => {
    try {
      if (engine === undefined || events === undefined) {
        return;
      }
      const definition = events.get(event);
      if (definition === undefined) {
        return;
      }
      if (!isPlainFieldObject(fields as object)) {
        return;
      }
      const record = buildRecord(
        service,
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
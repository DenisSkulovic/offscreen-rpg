import { types } from 'node:util';
import { RUNTIME_ERROR_KINDS } from './error.js';
import type { LogLevel, RuntimeEventCatalog } from './event.js';
import type { RuntimeLogSink } from './destination.js';

export const EVENT_VERSION = 1;
const MAX_CATALOG_EVENTS = 128;
const MAX_ENUM_VALUES = 64;
const MAX_EVENT_NAME_LENGTH = 96;
const MAX_MESSAGE_UTF8_BYTES = 256;
const MAX_FIELD_COUNT = 8;
const MAX_ENUM_UTF8_BYTES = 64;
const SERVICE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const EVENT_NAME_PATTERN = /^[A-Za-z0-9._-]{1,96}$/;
const FIELD_NAME_PATTERN = /^[a-z][A-Za-z0-9_]{0,63}$/;
const PROTOTYPE_SENSITIVE_NAMES = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);
const RUNTIME_ERROR_KIND_SET = new Set<string>(RUNTIME_ERROR_KINDS);
const FIELD_SPEC_KEYS = new Set(['values', 'required', 'promote']);
const LOGGER_OPTION_KEYS = new Set(['service', 'events', 'sink']);

export type StoredFieldSpec = Readonly<{
  readonly values: readonly string[];
  readonly required: boolean;
  readonly promote?: 'errorKind';
}>;

export type StoredEventDefinition = Readonly<{
  readonly level: LogLevel;
  readonly message: string;
  readonly fields: ReadonlyMap<string, StoredFieldSpec>;
}>;

export type ValidatedLogRecord = Readonly<{
  readonly timestamp: string;
  readonly eventVersion: number;
  readonly service: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly message: string;
  readonly correlation?: Readonly<Record<string, string>>;
  readonly errorKind?: string;
}>;

export type FieldCapture =
  | Readonly<{ readonly kind: 'absent' }>
  | Readonly<{ readonly kind: 'invalid' }>
  | Readonly<{ readonly kind: 'value'; readonly value: string }>;

export type ResolvedLoggerOptions = Readonly<{
  readonly service: string;
  readonly events: ReadonlyMap<string, StoredEventDefinition>;
  readonly sink: RuntimeLogSink;
}>;

export function exceedsUtf8Limit(value: string, limit: number): boolean {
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

function isOwnEnumerableDataDescriptor(
  descriptor: PropertyDescriptor,
): boolean {
  return (
    descriptor.enumerable === true &&
    descriptor.get === undefined &&
    descriptor.set === undefined
  );
}

function readOwnEnumerableDataValue(
  object: object,
  key: PropertyKey,
): unknown | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined) {
    return undefined;
  }
  if (!isOwnEnumerableDataDescriptor(descriptor)) {
    return undefined;
  }
  return descriptor.value;
}

function ownReflectEnumerableStringKeys(
  object: object,
): string[] | undefined {
  const keys = Reflect.ownKeys(object);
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

function isValidFieldName(name: string): boolean {
  return (
    FIELD_NAME_PATTERN.test(name) && !PROTOTYPE_SENSITIVE_NAMES.has(name)
  );
}

function enumArrayOwnKeysAreContiguous(values: unknown[]): boolean {
  const ownKeys = Reflect.ownKeys(values);
  const expectedCount = values.length + 1;
  if (ownKeys.length !== expectedCount) {
    return false;
  }
  const seen = new Set<PropertyKey>();
  for (const key of ownKeys) {
    if (key === 'length') {
      seen.add('length');
      continue;
    }
    if (typeof key !== 'string') {
      return false;
    }
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= values.length) {
      return false;
    }
    seen.add(key);
  }
  if (!seen.has('length')) {
    return false;
  }
  for (let index = 0; index < values.length; index += 1) {
    if (!seen.has(String(index))) {
      return false;
    }
  }
  return true;
}

function copyEnumValues(values: unknown[]): string[] | undefined {
  if (values.length === 0 || values.length > MAX_ENUM_VALUES) {
    return undefined;
  }
  if (!enumArrayOwnKeysAreContiguous(values)) {
    return undefined;
  }
  const copied: string[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(values, String(index));
    if (descriptor === undefined) {
      return undefined;
    }
    if (!isOwnEnumerableDataDescriptor(descriptor)) {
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

function readDefinitionLevel(definition: object): LogLevel | undefined {
  const level = readOwnEnumerableDataValue(definition, 'level');
  if (level !== 'info' && level !== 'warn' && level !== 'error') {
    return undefined;
  }
  return level;
}

function readDefinitionMessage(definition: object): string | undefined {
  const message = readOwnEnumerableDataValue(definition, 'message');
  if (typeof message !== 'string') {
    return undefined;
  }
  if (exceedsUtf8Limit(message, MAX_MESSAGE_UTF8_BYTES)) {
    return undefined;
  }
  return message;
}

function validateFieldSpec(
  fieldName: string,
  rawSpec: unknown,
): StoredFieldSpec | undefined {
  if (rawSpec === null || typeof rawSpec !== 'object' || types.isProxy(rawSpec)) {
    return undefined;
  }
  if (!isPlainFieldObject(rawSpec)) {
    return undefined;
  }
  const specKeys = Reflect.ownKeys(rawSpec);
  for (const key of specKeys) {
    if (typeof key !== 'string' || !FIELD_SPEC_KEYS.has(key)) {
      return undefined;
    }
    const descriptor = Object.getOwnPropertyDescriptor(rawSpec, key);
    if (descriptor === undefined || !isOwnEnumerableDataDescriptor(descriptor)) {
      return undefined;
    }
  }
  const rawValues = readOwnEnumerableDataValue(rawSpec, 'values');
  if (!Array.isArray(rawValues) || types.isProxy(rawValues)) {
    return undefined;
  }
  const copiedValues = copyEnumValues(rawValues);
  if (copiedValues === undefined) {
    return undefined;
  }
  let required = false;
  const requiredValue = readOwnEnumerableDataValue(rawSpec, 'required');
  if (requiredValue !== undefined) {
    if (requiredValue !== true && requiredValue !== false) {
      return undefined;
    }
    required = requiredValue === true;
  }
  let promote: 'errorKind' | undefined;
  const promoteValue = readOwnEnumerableDataValue(rawSpec, 'promote');
  if (promoteValue !== undefined) {
    if (promoteValue !== 'errorKind') {
      return undefined;
    }
    if (fieldName !== 'errorKind') {
      return undefined;
    }
    promote = 'errorKind';
  }
  if (promote === 'errorKind') {
    for (const item of copiedValues) {
      if (!RUNTIME_ERROR_KIND_SET.has(item)) {
        return undefined;
      }
    }
  }
  return {
    values: Object.freeze(copiedValues.slice()),
    required,
    ...(promote === 'errorKind' ? { promote: 'errorKind' as const } : {}),
  };
}

function validateAndCopyEvents(
  catalog: RuntimeEventCatalog,
): Map<string, StoredEventDefinition> | undefined {
  if (!isPlainFieldObject(catalog as object)) {
    return undefined;
  }
  const eventNames = ownReflectEnumerableStringKeys(catalog);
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
    const definition = readOwnEnumerableDataValue(catalog, eventName);
    if (definition === null || typeof definition !== 'object') {
      return undefined;
    }
    if (!isPlainFieldObject(definition as object)) {
      return undefined;
    }
    const definitionKeys = ownReflectEnumerableStringKeys(definition as object);
    if (definitionKeys === undefined) {
      return undefined;
    }
    const level = readDefinitionLevel(definition as object);
    if (level === undefined) {
      return undefined;
    }
    const message = readDefinitionMessage(definition as object);
    if (message === undefined) {
      return undefined;
    }
    const fieldMap = new Map<string, StoredFieldSpec>();
    const rawFields = readOwnEnumerableDataValue(definition as object, 'fields');
    if (rawFields !== undefined) {
      if (!isPlainFieldObject(rawFields as object)) {
        return undefined;
      }
      const fieldNames = ownReflectEnumerableStringKeys(rawFields as object);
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
        const spec = readOwnEnumerableDataValue(rawFields as object, fieldName);
        const validated = validateFieldSpec(fieldName, spec);
        if (validated === undefined) {
          return undefined;
        }
        fieldMap.set(fieldName, validated);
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

export function resolveLoggerOptions(
  options: unknown,
  defaultSink: RuntimeLogSink,
): ResolvedLoggerOptions | undefined {
  if (!isPlainFieldObject(options)) {
    return undefined;
  }
  const optionKeys = Reflect.ownKeys(options);
  for (const key of optionKeys) {
    if (typeof key !== 'string' || !LOGGER_OPTION_KEYS.has(key)) {
      return undefined;
    }
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (descriptor === undefined || !isOwnEnumerableDataDescriptor(descriptor)) {
      return undefined;
    }
  }
  const serviceValue = readOwnEnumerableDataValue(options, 'service');
  if (!validateService(serviceValue)) {
    return undefined;
  }
  const eventsValue = readOwnEnumerableDataValue(options, 'events');
  const events = validateAndCopyEvents(eventsValue as RuntimeEventCatalog);
  if (events === undefined) {
    return undefined;
  }
  const sinkValue = readOwnEnumerableDataValue(options, 'sink');
  let sink = defaultSink;
  if (sinkValue !== undefined) {
    if (typeof sinkValue !== 'function') {
      return undefined;
    }
    sink = sinkValue as RuntimeLogSink;
  }
  return { service: serviceValue, events, sink };
}

export function captureStringField(
  object: Record<string, unknown>,
  key: string,
): FieldCapture {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined) {
    return { kind: 'absent' };
  }
  if (!isOwnEnumerableDataDescriptor(descriptor)) {
    return { kind: 'invalid' };
  }
  const value = descriptor.value;
  if (typeof value !== 'string') {
    return { kind: 'invalid' };
  }
  return { kind: 'value', value };
}

export function buildRecord(
  service: string,
  eventName: string,
  definition: StoredEventDefinition,
  input: Record<string, unknown>,
): ValidatedLogRecord | undefined {
  const correlation = Object.create(null) as Record<string, string>;
  let errorKind: string | undefined;

  for (const [fieldName, spec] of definition.fields) {
    const captured = captureStringField(input, fieldName);
    if (captured.kind === 'absent') {
      if (spec.required) {
        return undefined;
      }
      continue;
    }
    if (captured.kind === 'invalid') {
      return undefined;
    }
    const value = captured.value;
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

  const inputKeys = ownReflectEnumerableStringKeys(input);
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
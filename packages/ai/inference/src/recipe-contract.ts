import { canonicalJson } from './canonical-json.js';

const textEncoder = new TextEncoder();

const SCHEMA_MAX_DEPTH = 8;
const SCHEMA_MAX_PROPERTIES = 64;
const SCHEMA_MAX_UTF8_BYTES = 8192;

const PRIMITIVE_TYPES = new Set([
  'string',
  'boolean',
  'number',
  'integer',
  'null',
]);

const UNSUPPORTED_SCHEMA_KEYWORDS = new Set([
  '$ref',
  '$schema',
  '$id',
  '$defs',
  'definitions',
  'oneOf',
  'anyOf',
  'allOf',
  'not',
  'if',
  'then',
  'else',
  'const',
  'enum',
  'format',
  'pattern',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
  'default',
  'title',
  'description',
  'examples',
  'deprecated',
  'readOnly',
  'writeOnly',
  'contentEncoding',
  'contentMediaType',
  'nullable',
  'optional',
]);

const OBJECT_SCHEMA_KEYS = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
]);

const ARRAY_SCHEMA_KEYS = new Set(['type', 'items']);

const PRIMITIVE_SCHEMA_KEYS = new Set(['type']);

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function isPlainDataObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyOwnDataKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
): boolean {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      return false;
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
      return false;
    }
  }
  return true;
}

function hasUnpairedSurrogates(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= value.length) {
        return true;
      }
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function hasOnlyValidUnicodeScalars(value: string): boolean {
  if (hasUnpairedSurrogates(value)) {
    return false;
  }
  for (let index = 0; index < value.length; ) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      index += 2;
      continue;
    }
    if (code >= 0xd800 && code <= 0xdfff) {
      return false;
    }
    index += 1;
  }
  return true;
}

function hasForbiddenToolCallControl(value: string): boolean {
  for (let index = 0; index < value.length; ) {
    const code = value.charCodeAt(index);
    let codePoint = code;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      codePoint = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      index += 2;
    } else {
      index += 1;
    }
    if (
      (codePoint >= 0x0 && codePoint <= 0x1f) ||
      codePoint === 0x7f ||
      (codePoint >= 0x80 && codePoint <= 0x9f)
    ) {
      return true;
    }
  }
  return false;
}

type SchemaWalkState = {
  depth: number;
  propertyCount: number;
};

function readSchemaType(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value;
}

function assertNoUnsupportedKeys(
  record: Record<string, unknown>,
  allowedKeys: Set<string>,
): void {
  for (const key of Object.keys(record)) {
    if (UNSUPPORTED_SCHEMA_KEYWORDS.has(key)) {
      throw new Error(`unsupported schema keyword: ${key}`);
    }
    if (!allowedKeys.has(key)) {
      throw new Error(`unsupported schema keyword: ${key}`);
    }
  }
}

function walkClosedObjectSchema(
  schema: unknown,
  state: SchemaWalkState,
  isRoot: boolean,
): void {
  if (!isPlainDataObject(schema)) {
    throw new Error('schema must be a plain object');
  }

  state.depth += 1;
  if (state.depth > SCHEMA_MAX_DEPTH) {
    throw new Error('schema depth exceeds limit');
  }

  const type = readSchemaType(schema.type);
  if (type === null) {
    throw new Error('schema type must be a string');
  }
  if (Array.isArray(schema.type)) {
    throw new Error('union schema type refused');
  }

  if (type === 'object') {
    assertNoUnsupportedKeys(schema, OBJECT_SCHEMA_KEYS);

    if (!isPlainDataObject(schema.properties)) {
      throw new Error('object schema properties must be a plain object');
    }
    if (schema.additionalProperties !== false) {
      throw new Error('object schema must close additionalProperties');
    }
    if (!Array.isArray(schema.required)) {
      throw new Error('object schema required must be an array');
    }

    const propertyNames = Object.keys(schema.properties);
    const requiredNames = schema.required;
    const seenProperty = new Set<string>();
    for (const name of propertyNames) {
      if (seenProperty.has(name)) {
        throw new Error('duplicate property names refused');
      }
      seenProperty.add(name);
      state.propertyCount += 1;
      if (state.propertyCount > SCHEMA_MAX_PROPERTIES) {
        throw new Error('schema property count exceeds limit');
      }
      walkClosedObjectSchema(schema.properties[name], state, false);
    }

    const seenRequired = new Set<string>();
    for (const entry of requiredNames) {
      if (typeof entry !== 'string') {
        throw new Error('required entry must be a string');
      }
      if (seenRequired.has(entry)) {
        throw new Error('duplicate property names refused');
      }
      seenRequired.add(entry);
      if (!seenProperty.has(entry)) {
        throw new Error('optional property refused');
      }
    }
    if (seenRequired.size !== seenProperty.size) {
      throw new Error('optional property refused');
    }

    if (!isRoot && propertyNames.length === 0) {
      throw new Error('object schema must declare properties');
    }
    state.depth -= 1;
    return;
  }

  if (type === 'array') {
    assertNoUnsupportedKeys(schema, ARRAY_SCHEMA_KEYS);
    if (!Object.hasOwn(schema, 'items')) {
      throw new Error('array schema must declare one items schema');
    }
    walkClosedObjectSchema(schema.items, state, false);
    state.depth -= 1;
    return;
  }

  if (!PRIMITIVE_TYPES.has(type)) {
    throw new Error(`unsupported schema type: ${type}`);
  }

  assertNoUnsupportedKeys(schema, PRIMITIVE_SCHEMA_KEYS);
  if (type === 'null' && Object.keys(schema).length !== 1) {
    throw new Error('unsupported schema keyword on null type');
  }

  state.depth -= 1;
}

function validateClosedObjectSchema(schema: unknown): void {
  const state: SchemaWalkState = { depth: 0, propertyCount: 0 };
  walkClosedObjectSchema(schema, state, true);
  const type = readSchemaType((schema as Record<string, unknown>).type);
  if (type !== 'object') {
    throw new Error('root schema must be a closed object');
  }
  const bytes = utf8ByteLength(canonicalJson(schema));
  if (bytes > SCHEMA_MAX_UTF8_BYTES) {
    throw new Error('schema exceeds byte limit');
  }
}

export function isToolCallId(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (!hasOnlyValidUnicodeScalars(value)) {
    return false;
  }
  if (hasForbiddenToolCallControl(value)) {
    return false;
  }
  return utf8ByteLength(value) <= 128;
}

export function validateReadArguments(value: unknown): boolean {
  if (!isPlainDataObject(value)) {
    return false;
  }
  if (!hasOnlyOwnDataKeys(value, ['id'])) {
    return false;
  }
  const id = value.id;
  if (typeof id !== 'string' || id.length === 0) {
    return false;
  }
  if (!/\S/.test(id)) {
    return false;
  }
  if (!hasOnlyValidUnicodeScalars(id)) {
    return false;
  }
  if (utf8ByteLength(id) > 256) {
    return false;
  }
  try {
    if (utf8ByteLength(canonicalJson(value)) > 1024) {
      return false;
    }
  } catch {
    return false;
  }
  return true;
}

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') {
      deepFreeze(child as object);
    }
  }
  return Object.freeze(value);
}

const readSourceInputSchema = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
    },
  },
  required: ['id'],
  additionalProperties: false,
} as const;

const resultSchema = {
  type: 'object',
  properties: {
    answer: {
      type: 'string',
    },
  },
  required: ['answer'],
  additionalProperties: false,
} as const;

const registryBody = {
  schemaVersion: 1,
  modelId: 'openrouter:gpt-4o-mini-openai-e1',
  recipes: [
    {
      id: 'direct.v1',
      instructions:
        'Return one JSON object with the answer field. Do not call tools.',
      phases: ['terminal'],
      tool: null,
    },
    {
      id: 'read-then-result.v1',
      instructions:
        'Call read_source exactly once. Use its result to return one JSON object with the answer field.',
      phases: ['tool', 'terminal'],
      tool: {
        name: 'read_source',
        description: 'Read pinned source',
        strict: true,
        schema: readSourceInputSchema,
      },
    },
  ],
  result: {
    name: 'result_v1',
    schema: resultSchema,
  },
  bounds: {
    maxOutputTokens: 1024,
    toolIdBytes: 128,
    toolArgsBytes: 1024,
    readIdBytes: 256,
    readResultBytes: 8192,
    terminalBytes: 8192,
  },
} as const;

validateClosedObjectSchema(readSourceInputSchema);
validateClosedObjectSchema(resultSchema);

export const E1_RECIPE_REGISTRY = deepFreeze(registryBody);

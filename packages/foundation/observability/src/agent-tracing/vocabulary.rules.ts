import type {
  AttributeRule,
  MetadataRecord,
  TraceVocabulary,
} from './agent-tracing.types.js';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DECIMAL = /^(0|[1-9]\d{0,17})(\.\d{1,18})?$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** The span's attributes, or `undefined` when anything about the record is not declared. */
export function admittedAttributes(
  vocabulary: TraceVocabulary,
  record: MetadataRecord,
): Record<string, string | number> | undefined {
  const declaration = own(vocabulary, record.name);
  if (!declaration || !hasValidTimes(record)) {
    return undefined;
  }
  const attributes: Record<string, string | number> = {
    'openinference.span.kind': declaration.kind,
  };
  for (const [key, value] of Object.entries(record.attributes)) {
    if (value === undefined) {
      continue;
    }
    const rule = own(declaration.attributes, key);
    if (!rule || !accepts(rule, value)) {
      return undefined;
    }
    attributes[key] = value;
  }
  return attributes;
}

function accepts(rule: AttributeRule, value: string | number): boolean {
  if (rule.type === 'integer') {
    return (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= rule.min &&
      value <= rule.max
    );
  }
  return typeof value === 'string' && acceptsText(rule, value);
}

function acceptsText(
  rule: Exclude<AttributeRule, { readonly type: 'integer' }>,
  value: string,
): boolean {
  switch (rule.type) {
    case 'enum':
      return rule.values.includes(value);
    case 'uuid':
      return UUID.test(value);
    case 'decimal':
      return DECIMAL.test(value);
    case 'sha256':
      return SHA256.test(value);
  }
}

/** The entry for `key` only when it is the map's own: never an inherited property. */
function own<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

function hasValidTimes(record: MetadataRecord): boolean {
  return (
    Number.isFinite(record.startedAtMs) &&
    Number.isFinite(record.endedAtMs) &&
    record.endedAtMs >= record.startedAtMs
  );
}

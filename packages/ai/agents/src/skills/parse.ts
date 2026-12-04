// Node-side SKILL.md parser (E1 profile, SKL §4). Never imported from src/turn/**.
// Business refusals are returned as values; only a programming error would throw.
import { isMap, isScalar, parseDocument, type Scalar } from 'yaml';
import { z } from 'zod';

export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const SKILL_PARSE_LIMITS = Object.freeze({
  skillMdBytes: 64 * 1024,
  frontmatterBytes: 8 * 1024,
  rootPairs: 6,
  metadataPairs: 32,
  nameChars: 64,
  descriptionChars: 1024,
  licenseChars: 500,
  compatibilityChars: 500,
  allowedToolsChars: 1024,
  metadataChars: 256,
});

export interface SkillFrontmatter {
  readonly name: string;
  readonly description: string;
  readonly license?: string;
  readonly compatibility?: string;
  /** Inert experimental text: never passed to tool authorization or exposure. */
  readonly allowedTools?: string;
  /** Inert human labels; null-prototype and frozen. */
  readonly metadata: Readonly<Record<string, string>>;
}

export type SkillParseResult =
  | { ok: true; frontmatter: SkillFrontmatter; body: string }
  | { ok: false; code: SkillParseCode };

export type SkillParseCode =
  | 'too-large'
  | 'invalid-utf8'
  | 'bom'
  | 'nul'
  | 'lone-surrogate'
  | 'forbidden-control'
  | 'frontmatter-missing'
  | 'frontmatter-too-large'
  | 'bare-cr'
  | 'directive'
  | 'yaml-invalid'
  | 'not-a-map'
  | 'anchor-or-tag'
  | 'alias-or-collection'
  | 'non-string'
  | 'duplicate-key'
  | 'unknown-field'
  | 'unsafe-key'
  | 'too-many-fields'
  | 'invalid-field'
  | 'name-mismatch'
  | 'empty-body';

const ROOT_FIELDS: ReadonlySet<string> = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'prototype', 'constructor', '<<']);
// Everything below U+0020 except tab and LF, plus DEL and C1.
const FORBIDDEN_CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/u;
const LONE_SURROGATE = /\p{Cs}/u;

const codePoints = (value: string): number => Array.from(value).length;
const text = (max: number) =>
  z.string().refine((v) => v.trim().length > 0 && codePoints(v) <= max && !LONE_SURROGATE.test(v) && !FORBIDDEN_CONTROL.test(v));

const rootSchema = z.strictObject({
  name: z.string().min(1).max(SKILL_PARSE_LIMITS.nameChars).regex(SKILL_NAME_PATTERN),
  description: text(SKILL_PARSE_LIMITS.descriptionChars),
  license: text(SKILL_PARSE_LIMITS.licenseChars).optional(),
  compatibility: text(SKILL_PARSE_LIMITS.compatibilityChars).optional(),
  'allowed-tools': text(SKILL_PARSE_LIMITS.allowedToolsChars).optional(),
});
const metadataEntry = z.string().refine(
  (v) => codePoints(v) <= SKILL_PARSE_LIMITS.metadataChars && !LONE_SURROGATE.test(v) && !FORBIDDEN_CONTROL.test(v),
);

const refuse = (code: SkillParseCode): { ok: false; code: SkillParseCode } => ({ ok: false, code });

/** Finds only the outer `---` boundary (LF or CRLF); the header is never parsed by regex. */
function splitFrontmatter(source: string): { header: string; body: string } | undefined {
  const opening = /^---\r?\n/.exec(source);
  if (opening === null) return undefined;
  let offset = opening[0].length;
  while (offset <= source.length) {
    const newline = source.indexOf('\n', offset);
    const lineEnd = newline === -1 ? source.length : newline;
    const line = source.slice(offset, lineEnd).replace(/\r$/, '');
    if (line === '---') {
      return {
        header: source.slice(opening[0].length, offset),
        body: newline === -1 ? '' : source.slice(newline + 1),
      };
    }
    if (newline === -1) return undefined;
    offset = newline + 1;
  }
  return undefined;
}

/** Strict scalar string: untagged, unanchored, a real string (never coerced). */
function stringScalar(node: unknown): { value: string } | SkillParseCode {
  if (!isScalar(node)) return 'alias-or-collection';
  const scalar = node as Scalar;
  if (scalar.tag !== undefined || scalar.anchor !== undefined) return 'anchor-or-tag';
  return typeof scalar.value === 'string' ? { value: scalar.value } : 'non-string';
}

export function parseSkillMarkdown(directoryName: string, bytes: Uint8Array): SkillParseResult {
  // 1. Byte-level refusals before any decoding or parser call.
  if (bytes.byteLength > SKILL_PARSE_LIMITS.skillMdBytes) return refuse('too-large');
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return refuse('bom');
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return refuse('invalid-utf8');
  }
  if (source.includes('\u0000')) return refuse('nul');

  // 2. Outer boundary and header-only checks (size cap applies before the YAML parser is called).
  const parts = splitFrontmatter(source);
  if (parts === undefined) return refuse('frontmatter-missing');
  if (new TextEncoder().encode(parts.header).byteLength > SKILL_PARSE_LIMITS.frontmatterBytes) return refuse('frontmatter-too-large');
  if (/\r(?!\n)/.test(parts.header)) return refuse('bare-cr');
  // No directives, document start or document end inside the header.
  if (/^(?:%|---|\.\.\.)/m.test(parts.header)) return refuse('directive');
  if (parts.body.trim().length === 0) return refuse('empty-body');
  if (LONE_SURROGATE.test(source)) return refuse('lone-surrogate');

  // 3. YAML AST with the exact profile options; toJS is never called.
  let document;
  try {
    document = parseDocument(parts.header, {
      version: '1.2',
      schema: 'core',
      strict: true,
      uniqueKeys: true,
      merge: false,
      resolveKnownTags: false,
      customTags: [],
      prettyErrors: false,
    });
  } catch {
    return refuse('yaml-invalid');
  }
  if (document.errors.length > 0) {
    return refuse(document.errors.some((e) => e.code === 'DUPLICATE_KEY') ? 'duplicate-key' : 'yaml-invalid');
  }
  if (document.warnings.length > 0) return refuse('anchor-or-tag'); // unresolved tags surface as warnings
  if (document.directives.docStart !== null || document.directives.docEnd) return refuse('directive');
  const root = document.contents;
  if (!isMap(root)) return refuse('not-a-map');
  if (root.tag !== undefined || root.anchor !== undefined) return refuse('anchor-or-tag');
  if (root.items.length > SKILL_PARSE_LIMITS.rootPairs) return refuse('too-many-fields');

  // 4. Copy top-level pairs into a fixed object; metadata is the only nested map.
  const fields = new Map<string, string>();
  let metadata: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const pair of root.items) {
    const key = stringScalar(pair.key);
    if (typeof key === 'string') return refuse(key);
    if (UNSAFE_KEYS.has(key.value)) return refuse('unsafe-key');
    if (!ROOT_FIELDS.has(key.value)) return refuse('unknown-field');
    if (fields.has(key.value) || (key.value === 'metadata' && fields.has('metadata'))) return refuse('duplicate-key');
    if (key.value === 'metadata') {
      const map = pair.value;
      if (!isMap(map)) return refuse(isScalar(map) ? 'non-string' : 'alias-or-collection');
      if (map.tag !== undefined || map.anchor !== undefined) return refuse('anchor-or-tag');
      if (map.items.length > SKILL_PARSE_LIMITS.metadataPairs) return refuse('too-many-fields');
      metadata = Object.create(null) as Record<string, string>;
      for (const entry of map.items) {
        const name = stringScalar(entry.key);
        if (typeof name === 'string') return refuse(name);
        const value = stringScalar(entry.value);
        if (typeof value === 'string') return refuse(value);
        if (UNSAFE_KEYS.has(name.value)) return refuse('unsafe-key');
        if (name.value.length === 0 || name.value in metadata) return refuse(name.value.length === 0 ? 'invalid-field' : 'duplicate-key');
        if (!metadataEntry.safeParse(name.value).success || !metadataEntry.safeParse(value.value).success) return refuse('invalid-field');
        metadata[name.value] = value.value;
      }
      fields.set('metadata', '');
      continue;
    }
    const value = stringScalar(pair.value);
    if (typeof value === 'string') return refuse(value);
    fields.set(key.value, value.value);
  }

  // 5. Closed-shape validation of the extracted values.
  const shape = rootSchema.safeParse(Object.fromEntries([...fields].filter(([k]) => k !== 'metadata')));
  if (!shape.success) return refuse('invalid-field');
  if (shape.data.name !== directoryName) return refuse('name-mismatch');
  const frontmatter: SkillFrontmatter = Object.freeze({
    name: shape.data.name,
    description: shape.data.description,
    ...(shape.data.license === undefined ? {} : { license: shape.data.license }),
    ...(shape.data.compatibility === undefined ? {} : { compatibility: shape.data.compatibility }),
    ...(shape.data['allowed-tools'] === undefined ? {} : { allowedTools: shape.data['allowed-tools'] }),
    metadata: Object.freeze(metadata),
  });
  return { ok: true, frontmatter, body: parts.body };
}

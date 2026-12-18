import { createHash } from 'node:crypto';
import { digestOf, encodeFull, type Frame } from '@offscreen/text-versioning';
import type { Tx } from '@offscreen/db';
import { storyPlayContent } from '../db/tables/index.js';

/** A JSON value; `undefined` members are omitted from the canonical text. */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue | undefined };

/** Body of a free-text intent field; the intent itself carries only its digest. */
export interface IntentContent {
  readonly digest: string;
  readonly byteLength: number;
  readonly frame: Frame;
}

export interface PreparedIntent {
  /** Complete escaped canonical JSON; exact string equality is authoritative. */
  readonly intent: string;
  readonly intentDigest: string;
  /** Distinct free-text bodies, ordered by digest. */
  readonly contents: readonly IntentContent[];
}

/**
 * Canonical JSON: members sorted by code-unit order, `undefined` members omitted,
 * and every character outside printable ASCII written as a `\uXXXX` escape (a
 * non-BMP character as its surrogate pair). The result is pure ASCII, so it holds
 * NUL, lone surrogates and non-BMP text safely in a PostgreSQL `text` column, and
 * equal values give byte-equal text.
 */
export function canonicalIntentJson(value: JsonValue): string {
  return asciiEscape(canonical(value));
}

const isJsonArray = (value: JsonValue): value is readonly JsonValue[] =>
  Array.isArray(value);

function canonical(value: JsonValue | undefined): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new RangeError('intent numbers must be finite');
    }
    return JSON.stringify(value);
  }
  if (isJsonArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  const entries = Object.entries(value)
    .filter(([, member]) => member !== undefined)
    .sort(([a], [b]) => {
      if (a === b) {
        return 0;
      }
      return a < b ? -1 : 1;
    });
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

function asciiEscape(json: string): string {
  return json.replace(
    /[^ -~]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export const sha256Hex = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * Builds the canonical intent of one command. Each free-text field becomes its
 * content digest inside the intent; its body is returned to be stored as a
 * `story_play_content` row, so erasure reaches it without changing replay
 * equality. Throws `RangeError` for text that is not well-formed Unicode or
 * exceeds the codec cap (the caller turns it into `invalid-input`).
 */
export async function prepareIntent(input: {
  readonly envelope: Readonly<Record<string, JsonValue | undefined>>;
  readonly texts: Readonly<Record<string, string>>;
}): Promise<PreparedIntent> {
  const digests: Record<string, string> = {};
  const byDigest = new Map<string, IntentContent>();
  for (const [name, text] of Object.entries(input.texts)) {
    const digest = digestOf(text);
    digests[name] = digest;
    if (!byDigest.has(digest)) {
      byDigest.set(digest, {
        digest,
        byteLength: Buffer.byteLength(text, 'utf8'),
        frame: await encodeFull(text),
      });
    }
  }
  const intent = canonicalIntentJson({ ...input.envelope, texts: digests });
  return {
    intent,
    intentDigest: sha256Hex(intent),
    contents: [...byDigest.values()].sort((a, b) => {
      if (a.digest === b.digest) {
        return 0;
      }
      return a.digest < b.digest ? -1 : 1;
    }),
  };
}

/**
 * Stores the free-text bodies as parentless authoritative content. The caller holds
 * the shared content scope lock. A body that already exists (the same text twice,
 * or earlier content) is left untouched: a launch's story is new, so no earlier row
 * exists, and no upgrade of an existing row is needed here. Parentless full frames are
 * what `putContent` writes for a brand-new story (no captured base, so no delta), so the
 * stored rows are equivalent.
 */
export async function storeIntentContent(
  tx: Tx,
  storyId: string,
  contents: readonly IntentContent[],
): Promise<void> {
  for (const c of contents) {
    await tx
      .insert(storyPlayContent)
      .values({
        storyId,
        digest: c.digest,
        mediaType: 'text/plain; charset=utf-8',
        byteLength: c.byteLength,
        encoding: c.frame.encoding,
        baseDigest: null,
        depth: 0,
        chainBytes: 0,
        payload: c.frame.payload,
        class: 'authoritative',
      })
      .onConflictDoNothing();
  }
}

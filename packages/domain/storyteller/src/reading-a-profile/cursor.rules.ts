import { PROFILE_LIMITS } from '../schemas/storyteller.schema.js';
import { pageLimitSchema, uuidSchema } from '../profiles/profile.schema.js';

/*
 * Page sizes and opaque cursors for the catalogue and for history. Every value
 * is validated here before it reaches SQL.
 */

export interface PageOptions {
  limit?: number;
  cursor?: string;
}

/** A validated page size and keyset position `[createdAt, id]`. */
export interface PageInput {
  limit: number;
  after: [string, string] | undefined;
}

/** Undefined when the cursor is not in its exact form. */
export function readPageInput(options: PageOptions): PageInput | undefined {
  const limit = pageLimitSchema.parse(options.limit ?? PROFILE_LIMITS.listMax);
  if (options.cursor === undefined) {
    return { limit, after: undefined };
  }
  const after = decodeCatalogueCursor(options.cursor);
  return after && { limit, after };
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;
// ignoreBOM keeps a leading BOM in the text, so the exact-form checks refuse it.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * The text inside an opaque page cursor, or undefined. The length is bounded
 * before decoding, and only the canonical unpadded Base64URL form is accepted.
 */
function cursorText(cursor: string, maxChars: number): string | undefined {
  if (cursor.length > maxChars || !BASE64URL.test(cursor)) {
    return undefined;
  }
  const bytes = Buffer.from(cursor, 'base64url');
  if (bytes.toString('base64url') !== cursor) {
    return undefined;
  }
  try {
    return utf8.decode(bytes);
  } catch {
    return undefined;
  }
}

/** Bound shared with the HTTP query (`cursor` at most 512 characters). */
const MAX_CURSOR_CHARS = 512;

/** PostgreSQL ISO output of `timestamptz`, kept as text so microseconds survive. */
const TIMESTAMPTZ =
  /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?([+-])(\d{2})(?::(\d{2}))?$/;

function isTimestamptz(text: string): boolean {
  const match = TIMESTAMPTZ.exec(text);
  if (!match) {
    return false;
  }
  const part = (index: number) => Number(match[index] ?? 0);
  const [year, month, day] = [part(1), part(2), part(3)];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1 &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    part(4) <= 23 &&
    part(5) <= 59 &&
    part(6) <= 59 &&
    part(9) <= 15 &&
    part(10) <= 59
  );
}

const encodeCatalogueCursor = (createdAt: string, id: string) =>
  Buffer.from(JSON.stringify([createdAt, id])).toString('base64url');

/** `[createdAt, id]` from a catalogue cursor, or undefined. */
export function decodeCatalogueCursor(
  cursor: string,
): [string, string] | undefined {
  const text = cursorText(cursor, MAX_CURSOR_CHARS);
  if (text === undefined) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    typeof value[0] !== 'string' ||
    typeof value[1] !== 'string' ||
    JSON.stringify(value) !== text ||
    !isTimestamptz(value[0]) ||
    !uuidSchema.safeParse(value[1]).success
  ) {
    return undefined;
  }
  return [value[0], value[1]];
}

/** The largest PostgreSQL `integer` revision, 2147483647, encodes to 14 characters. */
const MAX_HISTORY_CURSOR_CHARS = 14;

export const encodeHistoryCursor = (revision: number) =>
  Buffer.from(String(revision), 'utf8').toString('base64url');

/** A positive revision number in canonical decimal, or undefined. */
export function decodeHistoryCursor(cursor: string): number | undefined {
  const text = cursorText(cursor, MAX_HISTORY_CURSOR_CHARS);
  if (text === undefined || !/^[1-9][0-9]{0,9}$/.test(text)) {
    return undefined;
  }
  const revision = Number(text);
  return revision <= 2_147_483_647 ? revision : undefined;
}

/** The first `limit` rows, and a cursor when the extra row shows more exist. */
export function cataloguePage<T extends { createdAt: string; id: string }>(
  rows: T[],
  limit: number,
): { rows: T[]; nextCursor?: string } {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return rows.length > limit && last
    ? { rows: page, nextCursor: encodeCatalogueCursor(last.createdAt, last.id) }
    : { rows: page };
}

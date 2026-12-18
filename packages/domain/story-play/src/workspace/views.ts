import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** `working` documents come from working_file; `base` documents from the pinned edition. */
export interface EffectiveDocument {
  readonly documentId: string;
  readonly path: string;
  /** The compare-and-swap token: the document's current revision_seq, 0 for an untouched base document. */
  readonly revision: number;
  /** SHA-256 of the exact UTF-8 text; a story content digest for `working`, a collection digest for `base`. */
  readonly digest: string;
  readonly byteLength: number;
  readonly origin: 'working' | 'base';
  readonly baseVersionId: string | null;
}

export type WorkingArea = 'candidate' | 'scratch';

const LONE_SURROGATE =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** A backslash, an ASCII control character or DEL: none can appear in a path. */
function hasBackslashOrControl(path: string): boolean {
  for (const character of path) {
    const code = character.codePointAt(0) ?? 0;
    if (character === '\\' || code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Logical path of a mount-relative path: '' is the root, `undefined` a path no document
 * can have (empty or dot segments, backslash, control characters, non-NFC, over 1024 bytes).
 * Never an absolute host path.
 */
export function toWorkingPath(path: string): string | undefined {
  const trimmed = path.replace(/^\/+/, '').replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '.') {
    return '';
  }
  if (Buffer.byteLength(trimmed, 'utf8') > 1024) {
    return undefined;
  }
  if (LONE_SURROGATE.test(trimmed) || trimmed !== trimmed.normalize('NFC')) {
    return undefined;
  }
  if (hasBackslashOrControl(trimmed)) {
    return undefined;
  }
  const segments = trimmed.split('/');
  return segments.some((s) => s === '' || s === '.' || s === '..')
    ? undefined
    : trimmed;
}

/** The compare-and-swap check: no expected token means no check (a create or blind overwrite). */
export const tokenMatches = (
  expectedMtime: Date | undefined,
  current: number,
): boolean =>
  expectedMtime === undefined || expectedMtime.getTime() === current;

export interface ViewFilter {
  readonly path?: string;
  /** Documents strictly under this directory prefix ('' = all). */
  readonly under?: string;
  readonly documentId?: string;
}

interface Row extends Record<string, unknown> {
  document_id: string;
  path: string;
  revision: string | number;
  digest: string;
  byte_length: string | number;
  origin: 'working' | 'base';
  base_version_id: string | null;
}

/**
 * `effective_documents(W)` (WSP E2 §3a): the live working rows of the area, plus, for the
 * candidate area only, every base document whose `document_id` has no live or removed row
 * in the set (a discarded base document shows its base again, with the discard revision
 * as its token). Masking is by identity, never by path. The scratch view has no base.
 */
export async function effectiveDocuments(
  tx: Tx,
  setId: string,
  area: WorkingArea,
  filter: ViewFilter = {},
): Promise<EffectiveDocument[]> {
  let prefix: string | undefined;
  if (filter.under !== undefined) {
    prefix = filter.under === '' ? '' : `${filter.under}/`;
  }
  const working = sql`
    select f.document_id, f.path, f.revision, r.content_digest as digest, c.byte_length,
           'working'::text as origin, f.base_version_id
    from working_file f
    join story_play_working_revision r
      on r.working_set_id = f.working_set_id and r.document_id = f.document_id
     and r.revision_seq = f.current_revision_seq
    join story_play_content c on c.story_id = r.story_id and c.digest = r.content_digest
    where f.working_set_id = ${setId} and f.area = ${area} and f.state = 'live'
      ${filter.path === undefined ? sql`` : sql`and f.path = ${filter.path}`}
      ${prefix === undefined || prefix === '' ? sql`` : sql`and starts_with(f.path, ${prefix})`}
      ${filter.documentId === undefined ? sql`` : sql`and f.document_id = ${filter.documentId}::uuid`}`;
  const base = sql`
    select v.document_id, v.path, coalesce(d.revision, 0) as revision, v.body_sha256 as digest,
           k.byte_length, 'base'::text as origin, v.version_id as base_version_id
    from working_set w
    join collection_document_version v
      on v.collection_id = w.collection_id and v.from_edition <= w.base_edition
     and (v.to_edition is null or v.to_edition > w.base_edition)
    join collection_content k on k.collection_id = v.collection_id and k.digest = v.body_sha256
    left join working_file d
      on d.working_set_id = w.id and d.document_id = v.document_id and d.state = 'discarded'
    where w.id = ${setId}
      and not exists (
        select 1 from working_file f
        where f.working_set_id = w.id and f.document_id = v.document_id
          and f.state in ('live', 'removed'))
      ${filter.path === undefined ? sql`` : sql`and v.path = ${filter.path}`}
      ${prefix === undefined || prefix === '' ? sql`` : sql`and starts_with(v.path, ${prefix})`}
      ${filter.documentId === undefined ? sql`` : sql`and v.document_id = ${filter.documentId}::uuid`}`;
  const query =
    area === 'candidate'
      ? sql`${working} union all ${base} order by path`
      : sql`${working} order by path`;
  const { rows } = await tx.execute<Row>(query);
  return rows.map((r) => ({
    documentId: r.document_id,
    path: r.path,
    revision: Number(r.revision),
    digest: r.digest,
    byteLength: Number(r.byte_length),
    origin: r.origin,
    baseVersionId: r.base_version_id,
  }));
}

/** The revision token of each discarded base document of the set. */
export async function discardRevisions(
  tx: Tx,
  setId: string,
): Promise<Map<string, number>> {
  const { rows } = await tx.execute<{
    document_id: string;
    revision: string | number;
  }>(sql`
    select document_id, revision from working_file
    where working_set_id = ${setId} and state = 'discarded'`);
  return new Map(rows.map((r) => [r.document_id, Number(r.revision)]));
}

/** Directory entries of `directory` ('' = root) from effective documents under it. */
export interface Listing {
  readonly name: string;
  readonly type: 'file' | 'directory';
  readonly size?: number;
}

export function listDirectory(
  documents: readonly EffectiveDocument[],
  directory: string,
): Listing[] {
  const prefix = directory === '' ? '' : `${directory}/`;
  const entries = new Map<string, Listing>();
  for (const doc of documents) {
    if (!doc.path.startsWith(prefix)) {
      continue;
    }
    const [first, ...rest] = doc.path.slice(prefix.length).split('/');
    if (first === undefined) {
      continue;
    }
    if (rest.length === 0) {
      entries.set(first, { name: first, type: 'file', size: doc.byteLength });
    } else if (!entries.has(first)) {
      entries.set(first, { name: first, type: 'directory' });
    }
  }
  return [...entries.values()];
}

import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { MAX_AT_HAND } from '../db/tables/index.js';

/** One served observation of the attempt with the ordinal of the effect that carried it. */
interface AtHandObservation {
  readonly scope: string;
  readonly documentId: string;
  readonly ordinal: number;
}

interface AtHandCandidate {
  /** `managed` or `adoption:<collection_id>@<edition>`. */
  readonly scope: string;
  readonly documentId: string;
  /** Larger is more recent; accepted supporting changes that were never read rank below every read. */
  readonly recency: number;
}

export interface AtHandRow extends Record<string, unknown> {
  readonly scope: string;
  readonly documentId: string;
  readonly versionId: string;
}

const byCode = (a: string, b: string) => {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
};

/**
 * R1-3, pure. `working:scratch` is dropped. `working:candidate` becomes `managed` only for a
 * member of the new committed edition (an unselected new document and a removal are
 * dropped). `adoption:<id>` is kept only if the configuration captured for this attempt
 * contains it. Changed supporting documents are `managed`. Ordered by recency, then
 * `document_id` (bytewise); duplicates keep their most recent rank. Uncapped: the cap
 * is applied after unresolvable entries are dropped (`finalizeAtHand`).
 */
export function convertAtHand(input: {
  readonly observations: readonly AtHandObservation[];
  readonly changedSupporting: readonly string[];
  readonly editionMembers: ReadonlySet<string>;
  readonly removed: ReadonlySet<string>;
  readonly adoptionScopes: ReadonlySet<string>;
}): AtHandCandidate[] {
  const best = new Map<string, AtHandCandidate>();
  const add = (scope: string, documentId: string, recency: number) => {
    const key = `${scope}\u0000${documentId}`;
    const held = best.get(key);
    if (held === undefined || held.recency < recency) {
      best.set(key, { scope, documentId, recency });
    }
  };
  for (const o of input.observations) {
    if (o.scope === 'working:candidate') {
      if (
        input.editionMembers.has(o.documentId) &&
        !input.removed.has(o.documentId)
      ) {
        add('managed', o.documentId, o.ordinal);
      }
    } else if (o.scope.startsWith('adoption:')) {
      if (input.adoptionScopes.has(o.scope)) {
        add(o.scope, o.documentId, o.ordinal);
      }
    }
  }
  for (const id of input.changedSupporting) {
    add('managed', id, -1);
  }
  return [...best.values()].sort(
    (a, b) =>
      b.recency - a.recency ||
      byCode(a.documentId, b.documentId) ||
      byCode(a.scope, b.scope),
  );
}

/** Pure: drops entries with no resolvable version, then caps at `MAX_AT_HAND`. */
export function finalizeAtHand(
  ordered: readonly AtHandCandidate[],
  versionOf: (scope: string, documentId: string) => string | undefined,
): AtHandRow[] {
  const rows: AtHandRow[] = [];
  for (const c of ordered) {
    const versionId = versionOf(c.scope, c.documentId);
    if (versionId !== undefined) {
      rows.push({ scope: c.scope, documentId: c.documentId, versionId });
    }
    if (rows.length === MAX_AT_HAND) {
      break;
    }
  }
  return rows;
}

/** `adoption:<collection_id>@<edition>` to its parts, or undefined. */
export function parseAdoptionScope(
  scope: string,
): { collectionId: string; edition: number } | undefined {
  const m = /^adoption:([0-9a-f-]{36})@(\d+)$/.exec(scope);
  if (m === null) {
    return undefined;
  }
  const collectionId = m[1];
  const edition = m[2];
  if (collectionId === undefined || edition === undefined) {
    return undefined;
  }
  return { collectionId, edition: Number(edition) };
}

/** Versions open at `edition` for the documents of one collection. */
async function versionsAt(
  tx: Tx,
  collectionId: string,
  edition: number,
  documentIds: readonly string[],
): Promise<Map<string, string>> {
  if (documentIds.length === 0) {
    return new Map();
  }
  const { rows } = await tx.execute<{
    document_id: string;
    version_id: string;
  }>(sql`
    select document_id, version_id from collection_document_version
    where collection_id = ${collectionId}
      and document_id = any(${sql.param([...documentIds])}::uuid[])
      and from_edition <= ${edition} and (to_edition is null or to_edition > ${edition})`);
  return new Map(rows.map((r) => [r.document_id, r.version_id]));
}

/**
 * The bodies the writer read with `read_file`, with the effect ordinal as recency. Search and
 * grep hits are discoveries, not reads (CAM-E2-D5/Q5); failed effects serve nothing.
 */
async function loadObservations(
  tx: Tx,
  attemptId: string,
): Promise<AtHandObservation[]> {
  const { rows } = await tx.execute<{
    ordinal: number;
    served_observations: unknown;
  }>(sql`
    select ordinal, served_observations from story_play_tool_effect
    where attempt_id = ${attemptId} and tool_name = 'read_file' and status = 'ok'
      and served_observations is not null
    order by ordinal`);
  const out: AtHandObservation[] = [];
  for (const r of rows) {
    if (!Array.isArray(r.served_observations)) {
      continue;
    }
    const served: unknown[] = r.served_observations;
    for (const o of served) {
      const scope: unknown =
        typeof o === 'object' && o !== null ? Reflect.get(o, 'scope') : null;
      const documentId: unknown =
        typeof o === 'object' && o !== null
          ? Reflect.get(o, 'document_id')
          : null;
      if (typeof scope === 'string' && typeof documentId === 'string') {
        out.push({ scope, documentId, ordinal: r.ordinal });
      }
    }
  }
  return out;
}

/** Adoption scopes of the configuration revision captured for the admission. */
async function loadAdoptionScopes(
  tx: Tx,
  storyId: string,
  configurationRevision: number,
): Promise<Set<string>> {
  const { rows } = await tx.execute<{ collection_id: string; edition: number }>(
    sql`select collection_id, edition from story_configuration_reference
        where story_id = ${storyId} and configuration_revision = ${configurationRevision}`,
  );
  return new Set(
    rows.map((r) => `adoption:${r.collection_id}@${String(r.edition)}`),
  );
}

/**
 * The new publication's immutable at-hand rows (R1-3), computed after the edition commit.
 * A generated publication converts the attempt's observations; an authored one has none.
 */
export async function computeAtHand(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly attemptId: string | null;
    readonly configurationRevision: number;
    readonly collectionId: string;
    readonly edition: number;
    readonly changedSupporting: readonly string[];
    readonly removed: readonly string[];
  },
): Promise<AtHandRow[]> {
  const observations =
    input.attemptId === null ? [] : await loadObservations(tx, input.attemptId);
  const candidates = [
    ...new Set([
      ...observations
        .filter((o) => o.scope === 'working:candidate')
        .map((o) => o.documentId),
      ...input.changedSupporting,
    ]),
  ];
  const managed = await versionsAt(
    tx,
    input.collectionId,
    input.edition,
    candidates,
  );
  const ordered = convertAtHand({
    observations,
    changedSupporting: input.changedSupporting.filter((id) => managed.has(id)),
    editionMembers: new Set(managed.keys()),
    removed: new Set(input.removed),
    adoptionScopes: await loadAdoptionScopes(
      tx,
      input.storyId,
      input.configurationRevision,
    ),
  });
  const adopted = new Map<string, Map<string, string>>();
  for (const scope of new Set(
    ordered.map((c) => c.scope).filter((s) => s !== 'managed'),
  )) {
    const parsed = parseAdoptionScope(scope);
    if (parsed === undefined) {
      continue;
    }
    adopted.set(
      scope,
      await versionsAt(
        tx,
        parsed.collectionId,
        parsed.edition,
        ordered.filter((c) => c.scope === scope).map((c) => c.documentId),
      ),
    );
  }
  return finalizeAtHand(ordered, (scope, id) =>
    scope === 'managed' ? managed.get(id) : adopted.get(scope)?.get(id),
  );
}

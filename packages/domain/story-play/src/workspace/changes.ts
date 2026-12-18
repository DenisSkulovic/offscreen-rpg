import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

export type ChangeKind = 'added' | 'modified' | 'moved' | 'removed' | 'scratch';

/** One entry of the change list: `effective_documents` compared with the base edition (R1-1). */
export interface Change {
  readonly kind: ChangeKind;
  readonly documentId: string;
  /** The live path; null for a removal. */
  readonly path: string | null;
  /** The path in the base edition; null for an added or scratch document. */
  readonly basePath: string | null;
  readonly baseVersionId: string | null;
  /** SHA-256 of the live text; null for a removal. */
  readonly bodySha256: string | null;
  /** The document's working-row revision, the compare-and-swap token. */
  readonly revision: number;
}

interface Row extends Record<string, unknown> {
  document_id: string;
  area: string;
  state: string;
  path: string;
  revision: string | number;
  base_version_id: string | null;
  base_path: string | null;
  base_sha: string | null;
  digest: string | null;
}

/** Pure classification of one working row against its base version; undefined means no net change. */
export function classifyChange(row: {
  area: string;
  state: string;
  path: string;
  basePath: string | null;
  baseSha: string | null;
  digest: string | null;
}): ChangeKind | undefined {
  if (row.state === 'discarded') {
    return undefined;
  }
  if (row.area === 'scratch') {
    return row.state === 'live' ? 'scratch' : undefined;
  }
  if (row.state === 'removed') {
    return row.basePath === null ? undefined : 'removed';
  }
  if (row.state !== 'live') {
    return undefined;
  }
  if (row.basePath === null) {
    return 'added';
  }
  if (row.path !== row.basePath) {
    return 'moved';
  }
  return row.digest !== row.baseSha ? 'modified' : undefined;
}

/** Every change of the set, ordered by path (removals by base path). Scratch is listed, never capturable. */
export async function listChanges(tx: Tx, setId: string): Promise<Change[]> {
  const { rows } = await tx.execute<Row>(sql`
    select f.document_id, f.area, f.state, f.path, f.revision, f.base_version_id,
           v.path as base_path, v.body_sha256 as base_sha, r.content_digest as digest
    from working_file f
    left join collection_document_version v on v.version_id = f.base_version_id
    left join story_play_working_revision r
      on r.working_set_id = f.working_set_id and r.document_id = f.document_id
     and r.revision_seq = f.current_revision_seq
    where f.working_set_id = ${setId} and f.state in ('live', 'removed')`);
  const changes: Change[] = [];
  for (const row of rows) {
    const kind = classifyChange({
      area: row.area,
      state: row.state,
      path: row.path,
      basePath: row.base_path,
      baseSha: row.base_sha,
      digest: row.digest,
    });
    if (kind === undefined) {
      continue;
    }
    changes.push({
      kind,
      documentId: row.document_id,
      path: kind === 'removed' ? null : row.path,
      basePath: row.base_path,
      baseVersionId: row.base_version_id,
      bodySha256: kind === 'removed' ? null : row.digest,
      revision: Number(row.revision),
    });
  }
  const key = (c: Change): string => c.path ?? c.basePath ?? '';
  return changes.sort((a, b) =>
    Buffer.compare(Buffer.from(key(a)), Buffer.from(key(b))),
  );
}

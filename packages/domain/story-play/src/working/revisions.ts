import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import type { WorkingArea } from './views.js';

/** Locks the set `FOR NO KEY UPDATE` and checks it belongs to the fenced attempt and is open, and that the fenced attempt's story is `storyId` (the story of every revision row written). `next` is `revision_seq + 1`; `commitRevision` stores it. */
export async function allocateRevision(
  tx: Tx,
  setId: string,
  attemptId: string,
  storyId: string,
): Promise<{ readonly revisionSeq: number }> {
  const { rows } = await tx.execute<{
    attempt_id: string;
    status: string;
    revision_seq: string | number;
  }>(sql`
    select s.attempt_id, s.status, s.revision_seq
    from working_set s
    join story_play_attempt a on a.id = s.attempt_id
    join story_play_admission m on m.id = a.admission_id and m.story_id = ${storyId}
    where s.id = ${setId} for no key update of s`);
  const set = rows[0];
  if (
    set === undefined ||
    set.attempt_id !== attemptId ||
    set.status !== 'open'
  )
    throw new AuthorityDenied();
  return { revisionSeq: Number(set.revision_seq) + 1 };
}

/** Stores the allocated revision; a replayed receipt allocates nothing. */
export async function commitRevision(
  tx: Tx,
  setId: string,
  revisionSeq: number,
): Promise<void> {
  await tx.execute(
    sql`update working_set set revision_seq = ${revisionSeq} where id = ${setId}`,
  );
}

export interface RevisionWrite {
  readonly setId: string;
  readonly storyId: string;
  readonly documentId: string;
  readonly revisionSeq: number;
  readonly state: 'live' | 'removed' | 'discarded';
  readonly digest: string | null;
}

/** Appends the revision row (story_id from the fenced story) and points working_file at it. */
export async function appendRevision(tx: Tx, w: RevisionWrite): Promise<void> {
  await tx.execute(sql`
    insert into story_play_working_revision
      (working_set_id, document_id, revision_seq, story_id, state, content_digest)
    values (${w.setId}, ${w.documentId}, ${w.revisionSeq}, ${w.storyId}, ${w.state}, ${w.digest})`);
}

export interface FileWrite {
  readonly setId: string;
  readonly documentId: string;
  readonly revisionSeq: number;
  readonly state: 'live' | 'removed' | 'discarded';
  readonly path: string;
}

/** A discarded or existing row of the document is updated in place; the revision row is written first. */
export async function pointFile(tx: Tx, f: FileWrite): Promise<void> {
  await tx.execute(sql`
    update working_file
    set state = ${f.state}, path = ${f.path}, current_revision_seq = ${f.revisionSeq},
        revision = ${f.revisionSeq}, updated_at = now()
    where working_set_id = ${f.setId} and document_id = ${f.documentId}`);
}

/** Creates the file row of a new document, or of a base document touched for the first time. */
export async function insertFile(
  tx: Tx,
  f: FileWrite & { area: WorkingArea; baseVersionId: string | null },
): Promise<void> {
  await tx.execute(sql`
    insert into working_file
      (working_set_id, document_id, base_version_id, area, state, path, current_revision_seq, revision)
    values (${f.setId}, ${f.documentId}, ${f.baseVersionId}, ${f.area}, ${f.state}, ${f.path},
            ${f.revisionSeq}, ${f.revisionSeq})`);
}

export async function fileRow(
  tx: Tx,
  setId: string,
  documentId: string,
): Promise<{ state: string } | undefined> {
  const { rows } = await tx.execute<{ state: string }>(sql`
    select state from working_file where working_set_id = ${setId} and document_id = ${documentId}::uuid`);
  return rows[0];
}

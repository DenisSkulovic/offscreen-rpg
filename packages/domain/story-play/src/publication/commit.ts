import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { commitManagedEdition } from '@offscreen/document-collections';
import { lockStoryRoot, requireCurrentParticipant } from '@offscreen/stories';
import type { Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../content/locks.js';
import { computeAtHand } from './writer-references.js';
import {
  storyPublication,
  storyPublicationAtHand,
  storyPublicationDocument,
} from '../db/tables/index.js';
import { settleDrafts, UnknownDraftError } from '../workspace/drafts/settle.js';
import {
  nextPassageOrdinal,
  PublicationRefusal,
  type PreparedPublication,
} from './prepare.js';

export interface PublicationResult {
  readonly publicationId: string;
  readonly sequence: number;
  readonly replayed: boolean;
}

/** Which admission predicate called the body. Not a caller-controlled clearance: it only selects the checks. */
export interface CommitInput {
  readonly prepared: PreparedPublication;
  readonly provenance: 'generated' | 'authored';
  /** Generated only: the exact executor the attempt was handed to. */
  readonly executorRef: string | null;
}

interface AdmissionRow {
  [column: string]: unknown;
  story_id: string;
  purpose: string;
  base_sequence: number;
  publication_sequence: number;
  publication_kind: 'foundation' | 'passage';
  publication_provenance: 'generated' | 'authored';
  configuration_revision: number;
}

/**
 * The one private publication body, in the CONVERGENCE section 3.2 order: story root, member,
 * shared story content scope lock, collection root, attempt, working set, content rows.
 * It runs in the caller's transaction and never commits. Every refusal throws
 * `PublicationRefusal`, so the caller's rollback leaves nothing; only a replay returns early.
 * `CodecBusyError` is the exception that is not a refusal: it is transient, it passes through
 * unconverted (also through `publishGenerated` and `publishPreparedOpening`), and the caller
 * must let it roll the whole transaction back (README "Codec saturation").
 * It is not exported from the package.
 */
export async function commitPublication(
  tx: Tx,
  input: CommitInput,
): Promise<PublicationResult> {
  const p = input.prepared;

  // 1. Story root FOR NO KEY UPDATE, member FOR SHARE, shared story content scope lock.
  const root = await lockStoryRoot(tx, p.storyId);
  if (root === undefined) {
    throw new PublicationRefusal('story-not-found');
  }
  await requireCurrentParticipant(tx, {
    storyId: p.storyId,
    userId: p.userId,
    capability: 'play',
  });
  await lockContentScopeShared(tx, p.storyId);
  if (root.managedCollectionId !== p.collectionId) {
    throw new PublicationRefusal('foreign-collection');
  }

  // Immutable admission facts, read under the root lock.
  const { rows: admissions } = await tx.execute<AdmissionRow>(sql`
    select story_id, purpose, base_sequence, publication_sequence, publication_kind,
           publication_provenance, configuration_revision
    from story_play_admission where id = ${p.admissionId}`);
  const admission = admissions[0];
  if (
    admission === undefined ||
    admission.story_id !== p.storyId ||
    admission.publication_provenance !== input.provenance
  ) {
    throw new PublicationRefusal('foreign-admission');
  }
  const sequence = Number(admission.publication_sequence);
  const baseSequence = Number(admission.base_sequence);

  // 2. Replay by admission, before the stale-base check and before any body is needed.
  const { rows: existing } = await tx.execute<{ id: string }>(sql`
    select id from story_publication where admission_id = ${p.admissionId}`);
  if (existing[0] !== undefined) {
    return { publicationId: existing[0].id, sequence, replayed: true };
  }

  if (input.provenance === 'authored') {
    if (admission.purpose !== 'prepared-opening' || baseSequence !== 0) {
      throw new PublicationRefusal('not-prepared-opening');
    }
    const { rows } = await tx.execute<{ n: string | number }>(sql`
      select count(*) as n from story_play_attempt where admission_id = ${p.admissionId}`);
    if (Number(rows[0]?.n ?? 0) > 0) {
      throw new PublicationRefusal('has-attempt');
    }
  } else if (p.attemptId === null) {
    throw new PublicationRefusal('foreign-admission');
  }

  // 1b. Under the shared scope lock no erasure can commit: every sealed body is live.
  await requireLiveContent(tx, p.storyId, p.digests);

  let priorId: string | null = null;
  if (baseSequence > 0) {
    const { rows } = await tx.execute<{ id: string }>(sql`
      select id from story_publication
      where story_id = ${p.storyId} and sequence = ${baseSequence}`);
    if (rows[0] === undefined) {
      throw new PublicationRefusal('base-missing');
    }
    priorId = rows[0].id;
  }
  let ordinal: number | null = null;
  if (admission.publication_kind === 'passage') {
    const { rows } = await tx.execute<{ max: number | null }>(sql`
      select max(passage_ordinal) as max from story_publication where story_id = ${p.storyId}`);
    ordinal = nextPassageOrdinal(rows[0]?.max ?? null);
  }

  // 3. effective_configuration_revision.
  const effectiveRevision = root.currentConfigurationRevision;

  // 4. The managed edition (collection root lock inside Collections).
  const edition = await commitManagedEdition(
    tx,
    { scopeId: `story:${p.storyId}`, actorId: p.userId },
    p.edition,
  );
  if (edition.kind === 'conflict' && edition.reason === 'base-edition') {
    throw new PublicationRefusal('stale-base');
  }
  if (edition.kind === 'no-op') {
    throw new PublicationRefusal('edition-no-effect');
  }
  if (edition.kind !== 'committed') {
    throw new PublicationRefusal('edition-refused');
  }

  // 5. Generated only: the attempt FOR UPDATE, sealed, exact executor, matching digest.
  if (input.provenance === 'generated') {
    const { rows } = await tx.execute<{
      status: string;
      executor_ref: string | null;
      sealed_digest: string | null;
    }>(sql`
      select status, executor_ref, sealed_digest from story_play_attempt
      where id = ${p.attemptId} and admission_id = ${p.admissionId} for update`);
    const attempt = rows[0];
    if (attempt === undefined || attempt.status !== 'sealed') {
      throw new PublicationRefusal('attempt-not-sealed');
    }
    if (
      input.executorRef === null ||
      attempt.executor_ref !== input.executorRef
    ) {
      throw new PublicationRefusal('executor-mismatch');
    }
    if (
      attempt.sealed_digest === null ||
      attempt.sealed_digest !== p.sealedDigest
    ) {
      throw new PublicationRefusal('digest-mismatch');
    }
  }

  // 6. story_publication and its documents.
  const passageVersion =
    p.passage === null
      ? undefined
      : edition.changed.find((c) =>
          p.passage?.kind === 'created'
            ? c.path === p.passage.path
            : c.documentId === p.passage?.documentId,
        );
  if (
    admission.publication_kind === 'passage' &&
    passageVersion === undefined
  ) {
    throw new PublicationRefusal('edition-no-effect');
  }
  const publicationId = randomUUID();
  await tx.insert(storyPublication).values({
    id: publicationId,
    storyId: p.storyId,
    sequence,
    admissionId: p.admissionId,
    attemptId: input.provenance === 'generated' ? p.attemptId : null,
    kind: admission.publication_kind,
    provenance: input.provenance,
    passageOrdinal: ordinal,
    priorPublicationId: priorId,
    collectionEdition: edition.edition,
    passageDocumentId: passageVersion?.documentId ?? null,
    passageVersionId: passageVersion?.versionId ?? null,
    offeredIntentions:
      admission.publication_kind === 'passage' ? p.offeredIntentions : null,
    effectiveConfigurationRevision: effectiveRevision,
    preparedReleaseKey: p.release?.key ?? null,
    preparedReleaseVersion: p.release?.version ?? null,
    preparedReleaseDigest: p.release?.digest ?? null,
  });
  if (edition.changed.length > 0) {
    await tx.insert(storyPublicationDocument).values(
      edition.changed.map((c) => ({
        publicationId,
        documentId: c.documentId,
        versionId: c.versionId,
        role:
          c.documentId === passageVersion?.documentId
            ? 'passage'
            : 'supporting',
      })),
    );
  }

  // 7. At-hand rows (R1-3), immutable.
  const atHand = await computeAtHand(tx, {
    storyId: p.storyId,
    attemptId: input.provenance === 'generated' ? p.attemptId : null,
    configurationRevision: Number(admission.configuration_revision),
    collectionId: p.collectionId,
    edition: edition.edition,
    changedSupporting: edition.changed
      .filter((c) => c.documentId !== passageVersion?.documentId)
      .map((c) => c.documentId),
    removed: edition.removed,
  });
  if (atHand.length > 0) {
    await tx.insert(storyPublicationAtHand).values(
      atHand.map((row, ordinalAt) => ({
        publicationId,
        ordinal: ordinalAt,
        scope: row.scope,
        documentId: row.documentId,
        versionId: row.versionId,
      })),
    );
  }

  // 8. Retained drafts.
  try {
    await settleDrafts(tx, {
      storyId: p.storyId,
      sequence,
      retain: p.privateRetain,
      release: p.releaseDrafts,
    });
  } catch (error) {
    if (error instanceof UnknownDraftError) {
      throw new PublicationRefusal('unknown-draft');
    }
    throw error;
  }

  // 9. Attempt published, working set settled (generated only); nothing is deleted.
  if (input.provenance === 'generated') {
    await tx.execute(sql`
      select id from working_set where attempt_id = ${p.attemptId} for update`);
    await tx.execute(sql`
      update story_play_attempt set status = 'published', terminal_at = now()
      where id = ${p.attemptId}`);
    await tx.execute(sql`
      update working_set set status = 'settled', settled_at = now()
      where attempt_id = ${p.attemptId}`);
  }
  return { publicationId, sequence, replayed: false };
}

/** Every digest exists and is not erased; an erased one is `content-erased`, a missing one `content-missing`. */
async function requireLiveContent(
  tx: Tx,
  storyId: string,
  digests: readonly string[],
): Promise<void> {
  if (digests.length === 0) {
    return;
  }
  const wanted = [...new Set(digests)];
  const { rows } = await tx.execute<{ digest: string; erased: boolean }>(sql`
    select digest, erased_at is not null as erased from story_play_content
    where story_id = ${storyId} and digest = any(${sql.param(wanted)}::text[])`);
  if (rows.some((r) => r.erased)) {
    throw new PublicationRefusal('content-erased');
  }
  if (rows.length !== wanted.length) {
    throw new PublicationRefusal('content-missing');
  }
}

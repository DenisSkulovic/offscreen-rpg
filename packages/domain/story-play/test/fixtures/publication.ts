// Row helpers for the publication native suites (WVW-08 T06b). Publications are inserted as the
// migrator where the publication bodies are not the subject; the runtime role may insert them but
// not update or delete (migration 0007).
import { createHash, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import {
  insertAttempt,
  seedNextAdmission,
  seedStory,
  type SeededStory,
} from './rows.js';
import type { StoryPlayFixture } from './postgres.js';

export interface PublicationRow extends Record<string, unknown> {
  storyId: string;
  admissionId: string;
  attemptId: string | null;
  sequence: number;
  kind: 'foundation' | 'passage';
  provenance?: 'generated' | 'authored';
  passageOrdinal?: number | null;
  priorId?: string | null;
  offered?: unknown;
  release?: boolean;
  id?: string;
  documentId?: string | null;
  versionId?: string | null;
}

function defaultPassageOrdinal(
  row: PublicationRow,
  passage: boolean,
): number | null {
  if (row.passageOrdinal !== undefined) {
    return row.passageOrdinal;
  }
  return passage ? 1 : null;
}

function defaultDocumentId(
  row: PublicationRow,
  passage: boolean,
): string | null {
  if (row.documentId !== undefined) {
    return row.documentId;
  }
  return passage ? randomUUID() : null;
}

function defaultVersionId(
  row: PublicationRow,
  passage: boolean,
): string | null {
  if (row.versionId !== undefined) {
    return row.versionId;
  }
  return passage ? randomUUID() : null;
}

function offeredJson(row: PublicationRow, passage: boolean): string | null {
  if (row.offered === undefined) {
    return passage ? JSON.stringify(['one', 'two', 'three']) : null;
  }
  if (row.offered === null) {
    return null;
  }
  return JSON.stringify(row.offered);
}

function releaseTriple(
  release: boolean | undefined,
  provenance: string,
): [string | null, string | null, string | null] {
  const tagged = Boolean(release) || provenance === 'authored';
  return tagged ? ['release', '1.0.0', 'f'.repeat(64)] : [null, null, null];
}

/** Inserts one `story_publication` row as given (a violation or a valid row); returns its id. */
export async function insertPublication(
  c: Client,
  r: PublicationRow,
): Promise<string> {
  const id = r.id ?? randomUUID();
  const passage = r.kind === 'passage';
  const provenance = r.provenance ?? 'generated';
  await c.query(
    `insert into story_publication
       (id, story_id, sequence, admission_id, attempt_id, kind, provenance, passage_ordinal,
        prior_publication_id, collection_edition, passage_document_id, passage_version_id,
        offered_intentions, effective_configuration_revision,
        prepared_release_key, prepared_release_version, prepared_release_digest)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10,$11,$12::jsonb,1,$13,$14,$15)`,
    [
      id,
      r.storyId,
      r.sequence,
      r.admissionId,
      r.attemptId,
      r.kind,
      provenance,
      defaultPassageOrdinal(r, passage),
      r.priorId ?? null,
      defaultDocumentId(r, passage),
      defaultVersionId(r, passage),
      offeredJson(r, passage),
      ...releaseTriple(r.release, provenance),
    ],
  );
  return id;
}

/** Copies member, configuration and intent from an existing admission into a raw admission row. */
export async function insertAdmission(
  c: Client,
  from: string,
  a: {
    purpose: string;
    baseSequence: number;
    baseKind: string | null;
    chosen?: number | null;
  },
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `insert into story_play_admission
       (id, story_id, purpose, base_sequence, base_kind, chosen_option_ordinal, member_id, configuration_revision, intent, execution_mode)
     select $1, story_id, $2, $3, $4, $5, member_id, configuration_revision, intent,
            case when $3::int = 0 then 'scripted' end
       from story_play_admission where id = $6`,
    [id, a.purpose, a.baseSequence, a.baseKind, a.chosen ?? null, from],
  );
  return id;
}

export { insertAttempt };

export interface Seeded extends SeededStory {
  foundationId: string;
}

/** A seeded story whose foundation is published as the migrator (publication body not under test). */
export async function seedFoundation(
  fx: StoryPlayFixture,
  c: Client,
  openingPolicy: 'continue' | 'hold' = 'hold',
): Promise<Seeded> {
  const story = await seedStory(fx, { openingPolicy });
  const foundationId = await insertPublication(c, {
    storyId: story.storyId,
    admissionId: story.admissionId,
    attemptId: story.attemptId,
    sequence: 1,
    kind: 'foundation',
  });
  return { ...story, foundationId };
}

export interface SeededPassage extends Seeded {
  openingAdmissionId: string;
  openingAttemptId: string;
  passageId: string;
}

/** Foundation, a seeded opening, and a passage publication at sequence 2 offering three intentions. */
export async function seedPassage(
  fx: StoryPlayFixture,
  c: Client,
): Promise<SeededPassage> {
  const s = await seedFoundation(fx, c);
  const opening = await seedNextAdmission(fx, s.storyId);
  const passageId = await insertPublication(c, {
    storyId: s.storyId,
    admissionId: opening.admissionId,
    attemptId: opening.attemptId,
    sequence: 2,
    kind: 'passage',
    priorId: s.foundationId,
  });
  return {
    ...s,
    openingAdmissionId: opening.admissionId,
    openingAttemptId: opening.attemptId,
    passageId,
  };
}

export const digestOf = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

// Row helpers for the publication native suites (WVW-08 T06b). Publications are inserted as the
// migrator where the publication bodies are not the subject; the runtime role may insert them but
// not update or delete (migration 0007).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { admitted, launchStory, type LaunchedStory } from './rows.js';
import type { StoryPlayFixture } from './postgres.js';

export interface PublicationRow {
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
      r.passageOrdinal === undefined ? (passage ? 1 : null) : r.passageOrdinal,
      r.priorId ?? null,
      r.documentId === undefined
        ? passage
          ? randomUUID()
          : null
        : r.documentId,
      r.versionId === undefined ? (passage ? randomUUID() : null) : r.versionId,
      r.offered === undefined
        ? passage
          ? JSON.stringify(['one', 'two', 'three'])
          : null
        : r.offered === null
          ? null
          : JSON.stringify(r.offered),
      r.release || provenance === 'authored' ? 'release' : null,
      r.release || provenance === 'authored' ? '1.0.0' : null,
      r.release || provenance === 'authored' ? 'f'.repeat(64) : null,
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
       (id, story_id, purpose, base_sequence, base_kind, chosen_option_ordinal, member_id, configuration_revision, intent)
     select $1, story_id, $2, $3, $4, $5, member_id, configuration_revision, intent
       from story_play_admission where id = $6`,
    [id, a.purpose, a.baseSequence, a.baseKind, a.chosen ?? null, from],
  );
  return id;
}

export async function insertAttempt(
  c: Client,
  admissionId: string,
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `insert into story_play_attempt (id, admission_id, ordinal, status) values ($1, $2, 1, 'running')`,
    [id, admissionId],
  );
  return id;
}

/** A launched initialization story (generated foundation not yet published). */
export const launched = (
  fx: StoryPlayFixture,
  extra: Partial<Record<string, unknown>> = {},
) => launchStory(fx, { extra });

export interface Seeded extends LaunchedStory {
  foundationId: string;
}

/** A launched story whose foundation is published as the migrator (publication body not under test). */
export async function seedFoundation(
  fx: StoryPlayFixture,
  c: Client,
  extra: Partial<Record<string, unknown>> = { openingPolicy: 'hold' },
): Promise<Seeded> {
  const l = await launched(fx, extra);
  const foundationId = await insertPublication(c, {
    storyId: l.storyId,
    admissionId: l.admissionId,
    attemptId: l.attemptId,
    sequence: 1,
    kind: 'foundation',
  });
  return { ...l, foundationId };
}

export interface SeededPassage extends Seeded {
  openingAdmissionId: string;
  openingAttemptId: string;
  passageId: string;
}

/** Foundation, an admitted opening-start, and a passage publication at sequence 2 offering three intentions. */
export async function seedPassage(
  fx: StoryPlayFixture,
  c: Client,
  openingStart: (s: Seeded) => Promise<{
    admissionId: string;
    attemptId: string | null;
  }>,
): Promise<SeededPassage> {
  const s = await seedFoundation(fx, c);
  const o = await openingStart(s);
  assert.ok(o.attemptId);
  const passageId = await insertPublication(c, {
    storyId: s.storyId,
    admissionId: o.admissionId,
    attemptId: o.attemptId,
    sequence: 2,
    kind: 'passage',
    priorId: s.foundationId,
  });
  return {
    ...s,
    openingAdmissionId: o.admissionId,
    openingAttemptId: o.attemptId,
    passageId,
  };
}

export const digestOf = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

export { admitted };

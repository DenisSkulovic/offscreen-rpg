import { sql } from 'drizzle-orm';
import {
  prepareManagedEdition,
  type PreparedManagedEdition,
} from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import { contentFailureClass } from '../content/errors.js';
import { readContentTexts } from '../content/read.js';
import type { CapturedChange } from '../workspace/capture.js';
import { offeredIntentionsSchema } from './proposal.js';
import type { SealedPassage, SealedProposal } from './submit-proposal.js';

const MEDIA_TYPE = 'text/plain; charset=utf-8';

export type PublicationRefusalCode =
  | 'content-erased'
  | 'content-missing'
  | 'corrupt'
  | 'story-not-found'
  | 'foreign-admission'
  | 'foreign-collection'
  | 'not-prepared-opening'
  | 'has-attempt'
  | 'base-missing'
  | 'stale-base'
  | 'edition-refused'
  | 'edition-no-effect'
  | 'attempt-not-sealed'
  | 'executor-mismatch'
  | 'digest-mismatch'
  | 'unknown-draft'
  | 'invalid-release'
  | 'selection-stale'
  | 'invalid-edition'
  | 'not-sealed';

/**
 * A publication refusal. Every refusal is thrown so the caller's transaction rolls back:
 * after the edition commit (step 4) a returned value would leave the edition behind.
 */
export class PublicationRefusal extends Error {
  constructor(readonly code: PublicationRefusalCode) {
    super(code);
    this.name = 'PublicationRefusal';
  }
}

export interface OfferedIntention {
  readonly label: string;
  readonly intent: string;
}

/** The passage of a publication: a new document created from text, or an existing working document. */
export type PreparedPassage =
  | { readonly kind: 'created'; readonly path: string }
  | { readonly kind: 'document'; readonly documentId: string };

/** Everything the transaction needs, computed outside it from sealed or verified-release rows only. */
export interface PreparedPublication {
  readonly storyId: string;
  /** The acting participant; the publication requires current `play` of this user. */
  readonly userId: string;
  readonly admissionId: string;
  readonly attemptId: string | null;
  readonly sealedDigest: string | null;
  readonly collectionId: string;
  readonly edition: PreparedManagedEdition;
  readonly passage: PreparedPassage | null;
  /** Documents the edition removes (dropped from at-hand). */
  readonly removed: readonly string[];
  /** Every story-content digest the publication relies on (step 1b). */
  readonly digests: readonly string[];
  readonly offeredIntentions: readonly OfferedIntention[] | null;
  readonly privateRetain: readonly {
    readonly path: string;
    readonly digest: string;
  }[];
  readonly releaseDrafts: readonly string[];
  readonly release: {
    readonly key: string;
    readonly version: string;
    readonly digest: string;
  } | null;
}

/** Pure: the next passage ordinal under the story root lock (previous maximum + 1). */
export const nextPassageOrdinal = (max: number | null): number =>
  (max ?? 0) + 1;

/** `passages/0007.md`: the collection path of a created passage of publication `sequence`. */
export const passagePathFor = (sequence: number): string =>
  `passages/${String(sequence).padStart(4, '0')}.md`;

/** A title from a path: its last segment without extension, 1..200 characters. */
export function titleOf(path: string): string {
  const last = path.split('/').at(-1) ?? '';
  const stem = last.replace(/\.[^.]*$/, '') || last || 'Untitled';
  return Array.from(stem).slice(0, 200).join('');
}

type EditionChange =
  | {
      kind: 'create';
      path: string;
      title: string;
      mediaType: string;
      body: string;
    }
  | {
      kind: 'update';
      documentId: string;
      expectedVersionId: string;
      path: string;
      body: string;
    }
  | { kind: 'remove'; documentId: string; expectedVersionId: string };

/**
 * Pure: the captured changes (and the passage) as typed edition changes with the working
 * document ids kept for creates (`ids[i]` is the working id of change `i`, or null for the
 * created passage). A moved document is an update with its path and body.
 */
export function editionChanges(input: {
  readonly changes: readonly CapturedChange[];
  readonly passage: SealedPassage | null;
  readonly passagePath: string;
  readonly texts: ReadonlyMap<string, string>;
}): { changes: EditionChange[]; ids: (string | null)[] } {
  const out: EditionChange[] = [];
  const ids: (string | null)[] = [];
  const text = (digest: string | null): string => {
    const body = digest === null ? undefined : input.texts.get(digest);
    if (body === undefined) {
      throw new PublicationRefusal('content-missing');
    }
    return body;
  };
  for (const c of input.changes) {
    if (c.kind === 'removed') {
      if (c.baseVersionId === null) {
        throw new PublicationRefusal('invalid-edition');
      }
      out.push({
        kind: 'remove',
        documentId: c.documentId,
        expectedVersionId: c.baseVersionId,
      });
    } else if (c.baseVersionId === null) {
      out.push(createOf(c.path, text(c.bodySha256)));
    } else {
      out.push({
        kind: 'update',
        documentId: c.documentId,
        expectedVersionId: c.baseVersionId,
        path: c.path ?? '',
        body: text(c.bodySha256),
      });
    }
    ids.push(c.documentId);
  }
  const p = input.passage;
  if (p !== null) {
    if (p.kind === 'direct') {
      out.push(createOf(input.passagePath, text(p.digest)));
      ids.push(null);
    } else if (p.baseVersionId === null) {
      out.push(createOf(p.path, text(p.digest)));
      ids.push(p.documentId);
    } else {
      out.push({
        kind: 'update',
        documentId: p.documentId ?? '',
        expectedVersionId: p.baseVersionId,
        path: p.path ?? '',
        body: text(p.digest),
      });
      ids.push(p.documentId);
    }
  }
  return { changes: out, ids };
}

const createOf = (path: string | null, body: string): EditionChange => ({
  kind: 'create',
  path: path ?? '',
  title: titleOf(path ?? ''),
  mediaType: MEDIA_TYPE,
  body,
});

/**
 * Validates the edition outside SQL (`prepareManagedEdition`) and keeps each created
 * document's working id, so a published candidate keeps the identity it had in the working
 * set (R1-3 at-hand membership, rename-follows-id). The edition digest excludes created ids.
 */
export function prepareEdition(input: {
  readonly storyId: string;
  readonly userId: string;
  readonly collectionId: string;
  readonly operationId: string;
  readonly baseEdition: number;
  readonly built: ReturnType<typeof editionChanges>;
}): PreparedManagedEdition {
  const result = prepareManagedEdition(
    { scopeId: `story:${input.storyId}`, actorId: input.userId },
    {
      collectionId: input.collectionId,
      operationId: input.operationId,
      baseEdition: input.baseEdition,
      changes: input.built.changes,
    },
  );
  if (result.kind !== 'ok') {
    throw new PublicationRefusal('invalid-edition');
  }
  const prepared = result.prepared;
  return {
    ...prepared,
    batch: {
      ...prepared.batch,
      changes: prepared.batch.changes.map((change, i) => {
        const id = input.built.ids[i];
        return change.kind === 'create' && id !== null && id !== undefined
          ? { ...change, documentId: id }
          : change;
      }),
    },
  };
}

interface AttemptRow extends Record<string, unknown> {
  [column: string]: unknown;
  attempt_id: string;
  admission_id: string;
  story_id: string;
  status: string;
  sealed_digest: string | null;
  sealed_proposal: SealedProposal | null;
  publication_sequence: number;
  publication_kind: string;
  collection_id: string;
}

/**
 * Reads the sealed attempt in its own transaction and builds the edition from the sealed
 * rows and their stored bodies only (never from the working set). An erased or missing
 * sealed body refuses and publishes nothing; the attempt stays `sealed`.
 *
 * Codec saturation rejects with `CodecBusyError`, never a `PublicationRefusal`: it is
 * transient, this read transaction wrote nothing, and the same call may be made again.
 */
export async function preparePublication(
  db: Db,
  input: { readonly attemptId: string; readonly userId: string },
): Promise<PreparedPublication> {
  try {
    return await db.transaction(async (tx) => {
      const { rows } = await tx.execute<AttemptRow>(sql`
        select a.id as attempt_id, a.admission_id, m.story_id, a.status, a.sealed_digest,
               a.sealed_proposal, m.publication_sequence, m.publication_kind, w.collection_id
        from story_play_attempt a
        join story_play_admission m on m.id = a.admission_id
        join working_set w on w.attempt_id = a.id
        where a.id = ${input.attemptId}`);
      const row = rows[0];
      if (row === undefined) {
        throw new PublicationRefusal('foreign-admission');
      }
      const sealed = row.sealed_proposal;
      if (
        row.status !== 'sealed' ||
        sealed === null ||
        row.sealed_digest === null
      ) {
        throw new PublicationRefusal('not-sealed');
      }
      const wanted: string[] = [
        ...sealed.changes.flatMap((c) =>
          c.bodySha256 === null ? [] : [c.bodySha256],
        ),
        ...(sealed.passage === null ? [] : [sealed.passage.digest]),
      ];
      const texts = await readContentTexts(tx, row.story_id, wanted);
      const sequence = row.publication_sequence;
      const passagePath = passagePathFor(sequence);
      const built = editionChanges({
        changes: sealed.changes,
        passage: sealed.passage,
        passagePath,
        texts,
      });
      let passage: PreparedPassage | null;
      if (sealed.passage === null) {
        passage = null;
      } else if (sealed.passage.kind === 'direct') {
        passage = { kind: 'created', path: passagePath };
      } else {
        passage = {
          kind: 'document',
          documentId: sealed.passage.documentId ?? '',
        };
      }
      const intentions = parseIntentions(
        sealed.offeredIntentions,
        row.publication_kind,
      );
      return {
        storyId: row.story_id,
        userId: input.userId,
        admissionId: row.admission_id,
        attemptId: row.attempt_id,
        sealedDigest: row.sealed_digest,
        collectionId: row.collection_id,
        edition: prepareEdition({
          storyId: row.story_id,
          userId: input.userId,
          collectionId: row.collection_id,
          // One operation per admission: a replay at Collections is the same edition.
          operationId: row.admission_id,
          baseEdition: sealed.baseEdition,
          built,
        }),
        passage,
        removed: sealed.changes
          .filter((c) => c.kind === 'removed')
          .map((c) => c.documentId),
        digests: [
          ...new Set([...wanted, ...sealed.privateRetain.map((r) => r.digest)]),
        ],
        offeredIntentions: intentions,
        privateRetain: sealed.privateRetain.map((r) => ({
          path: r.path,
          digest: r.digest,
        })),
        releaseDrafts: sealed.releaseDrafts,
        release: null,
      };
    });
  } catch (error) {
    const failure = contentFailureClass(error);
    if (failure === 'content-erased') {
      throw new PublicationRefusal('content-erased');
    }
    if (failure === 'corrupt') {
      throw new PublicationRefusal('corrupt');
    }
    throw error;
  }
}

function parseIntentions(
  value: unknown,
  kind: string,
): OfferedIntention[] | null {
  if (kind === 'foundation') {
    return null;
  }
  const parsed = offeredIntentionsSchema.safeParse(value);
  if (!parsed.success) {
    throw new PublicationRefusal('invalid-release');
  }
  return parsed.data;
}

/** A verified prepared release: production builds it only in `publication/verify-prepared.ts`. */
export interface PreparedRelease {
  readonly key: string;
  readonly version: string;
  readonly digest: string;
  readonly passage: {
    readonly path: string;
    readonly title?: string;
    readonly text: string;
  };
  readonly documents: readonly {
    readonly path: string;
    readonly title?: string;
    readonly text: string;
  }[];
  readonly offeredIntentions: readonly OfferedIntention[];
}

/**
 * Pure: the authored publication prepared from a verified release. The same strict
 * `offeredIntentions` schema as `submit_proposal` (1..4) is applied first, so an invalid
 * release is refused before anything is read or written.
 */
export function prepareAuthored(input: {
  readonly storyId: string;
  readonly userId: string;
  readonly admissionId: string;
  readonly collectionId: string;
  readonly release: PreparedRelease;
}): PreparedPublication {
  const r = input.release;
  const intentions = offeredIntentionsSchema.safeParse(r.offeredIntentions);
  if (
    !intentions.success ||
    r.key === '' ||
    r.version === '' ||
    !/^[0-9a-f]{64}$/.test(r.digest)
  ) {
    throw new PublicationRefusal('invalid-release');
  }
  const built: ReturnType<typeof editionChanges> = {
    changes: [r.passage, ...r.documents].map((d) => ({
      kind: 'create',
      path: d.path,
      title: d.title ?? titleOf(d.path),
      mediaType: MEDIA_TYPE,
      body: d.text,
    })),
    ids: [null, ...r.documents.map(() => null)],
  };
  return {
    storyId: input.storyId,
    userId: input.userId,
    admissionId: input.admissionId,
    attemptId: null,
    sealedDigest: null,
    collectionId: input.collectionId,
    edition: prepareEdition({
      storyId: input.storyId,
      userId: input.userId,
      collectionId: input.collectionId,
      operationId: input.admissionId,
      baseEdition: 0,
      built,
    }),
    passage: { kind: 'created', path: r.passage.path },
    removed: [],
    digests: [],
    offeredIntentions: intentions.data,
    privateRetain: [],
    releaseDrafts: [],
    release: { key: r.key, version: r.version, digest: r.digest },
  };
}

// Before a proposal is sealed: would exactly this selection publish? A seal is final, so a
// selection that publication would always refuse must be refused now, while the writer can
// still correct it. Everything here only reads, and a pass grants nothing: the seal
// transaction and the publication transaction each check again under their locks.

import { sql } from 'drizzle-orm';
import {
  listDocumentsAt,
  MAX_BATCH_BYTES,
  MAX_BATCH_CHANGES,
  pathSetCollision,
} from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import { canonicalIntentJson } from '../commands/intent.js';
import { contentFailureClass } from '../content/errors.js';
import { prepareContent, type PreparedContent } from '../content/write.js';
import { readContentTexts } from '../content/read.js';
import {
  captureSelected,
  CaptureRefusal,
  type CapturedChange,
  type Selection,
} from '../workspace/capture.js';
import { statementCanceller } from '../writing/retrieval/grep.js';
import type { SealedPassage } from './submit-proposal.js';
import {
  editionChanges,
  passagePathFor,
  PublicationRefusal,
  prepareEdition,
} from './prepare.js';

const DEFAULT_BUDGET_MS = 60_000;
const BODIES_PER_READ = 16;
const QUERY_CANCELED = '57014';

/** What was selected and from where. The seal compares it with what it captures under lock. */
export interface SelectionIdentity {
  readonly collectionId: string;
  readonly baseEdition: number;
  readonly publicationSequence: number;
  readonly captured: readonly CapturedChange[];
}

export const selectionFingerprint = (selection: SelectionIdentity): string =>
  canonicalIntentJson({
    ...selection,
    captured: selection.captured.map((change) => ({ ...change })),
  });

/** The passage as the seal stores it: the direct text, else the selected file, else none. */
export function sealedPassageOf(
  direct: PreparedContent | undefined,
  selected: CapturedChange | undefined,
): SealedPassage | null {
  if (direct !== undefined) {
    return {
      kind: 'direct',
      digest: direct.digest,
      documentId: null,
      baseVersionId: null,
      path: null,
      revision: null,
    };
  }
  if (selected === undefined) {
    return null;
  }
  return {
    kind: 'selected-file',
    digest: selected.bodySha256 ?? '',
    documentId: selected.documentId,
    baseVersionId: selected.baseVersionId,
    path: selected.path,
    revision: selected.revision,
  };
}

export type EditionRefusalCode =
  'invalid-passage' | 'batch-too-large' | 'invalid-edition' | 'path-collision';

export type Preflight =
  | {
      readonly kind: 'publishable';
      readonly fingerprint: string;
      /** The encoded direct passage, for the seal to store. */
      readonly direct: PreparedContent | undefined;
    }
  /** Publication would refuse this selection every time. */
  | { readonly kind: 'refused'; readonly code: EditionRefusalCode }
  /** The selection or a stored body could not be read; the seal rethrows this. */
  | { readonly kind: 'failed'; readonly error: unknown }
  /** Aborted, or the time budget or attempt deadline ran out. */
  | { readonly kind: 'out-of-time' }
  /** The call already has a receipt, or the attempt can no longer be written. */
  | { readonly kind: 'not-needed' };

export interface PreflightInput {
  readonly db: Db;
  readonly storyId: string;
  readonly attemptId: string;
  readonly setId: string;
  readonly effectKey: string;
  readonly directText: string | undefined;
  readonly selections: readonly Selection[];
  /** The last selection is the passage file. */
  readonly passageSelected: boolean;
  /** The attempt's persisted deadline. */
  readonly deadline: Date;
  readonly budgetMs: number | undefined;
  readonly signal: AbortSignal;
}

class OutOfTime extends Error {}

/** Runs one read, bounded by the time left and cancelled if the call is aborted. */
type Read = <T>(run: () => Promise<T>) => Promise<T>;

export async function preflightSelection(
  input: PreflightInput,
): Promise<Preflight> {
  const stopAt =
    performance.now() +
    Math.min(
      input.budgetMs ?? DEFAULT_BUDGET_MS,
      input.deadline.getTime() - Date.now(),
    );
  // Written so that an invalid deadline (NaN) counts as expired.
  const timeLeft = (): number => {
    const left = stopAt - performance.now();
    if (input.signal.aborted || !(left > 0)) {
      throw new OutOfTime();
    }
    return left;
  };
  try {
    timeLeft();
    return await input.db.transaction(
      async (tx) => {
        const { rows } = await tx.execute<{ pid: number }>(
          sql`select pg_backend_pid() as pid`,
        );
        const canceller = statementCanceller(
          () =>
            input.db.execute(sql`select pg_cancel_backend(${rows[0]?.pid})`),
          input.signal,
        );
        const read: Read = async (run) => {
          const limit = String(Math.ceil(timeLeft()));
          await canceller.track(() =>
            tx.execute(
              sql`select set_config('statement_timeout', ${limit}, true)`,
            ),
          );
          const result = await canceller.track(run);
          timeLeft();
          return result;
        };
        try {
          return await checkSelection(tx, read, input);
        } finally {
          await canceller.settle();
        }
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  } catch (error) {
    if (error instanceof OutOfTime || isQueryCanceled(error)) {
      return { kind: 'out-of-time' };
    }
    if (error instanceof PublicationRefusal) {
      return { kind: 'refused', code: 'invalid-edition' };
    }
    if (
      error instanceof CaptureRefusal ||
      contentFailureClass(error) !== undefined
    ) {
      return { kind: 'failed', error };
    }
    throw error;
  }
}

async function checkSelection(
  tx: Tx,
  read: Read,
  input: PreflightInput,
): Promise<Preflight> {
  const { storyId, setId, directText } = input;
  const { rows } = await read(() =>
    tx.execute<{
      collection_id: string;
      base_edition: number;
      admission_id: string;
      publication_sequence: number;
    }>(sql`
      select w.collection_id, w.base_edition, m.id as admission_id, m.publication_sequence
      from working_set w
      join story_play_attempt a on a.id = w.attempt_id
      join story_play_admission m on m.id = a.admission_id
      where w.id = ${setId} and a.id = ${input.attemptId} and m.story_id = ${storyId}
        and w.status = 'open' and a.status = 'running' and a.erasure_pending_at is null
        and not exists (
          select 1 from working_receipt r
          where r.working_set_id = w.id and r.effect_key = ${input.effectKey})`),
  );
  const set = rows[0];
  if (set === undefined) {
    return { kind: 'not-needed' };
  }

  const captured = await read(() =>
    captureSelected(tx, setId, input.selections),
  );
  // Collections' batch limits, checked on stored lengths before any body is decoded.
  const changeCount = captured.length + (directText === undefined ? 0 : 1);
  if (changeCount > MAX_BATCH_CHANGES) {
    return { kind: 'refused', code: 'batch-too-large' };
  }
  const digests = captured.flatMap((c) =>
    c.bodySha256 === null ? [] : [c.bodySha256],
  );
  const { rows: sizes } = await read(() =>
    tx.execute<{ digest: string; byte_length: number }>(sql`
      select digest, byte_length from story_play_content
      where story_id = ${storyId} and digest = any(${sql.param(digests)}::text[])`),
  );
  const sizeOf = new Map(sizes.map((r) => [r.digest, r.byte_length]));
  const totalBytes = digests.reduce(
    (total, digest) => total + (sizeOf.get(digest) ?? 0),
    Buffer.byteLength(directText ?? '', 'utf8'),
  );
  if (totalBytes > MAX_BATCH_BYTES) {
    return { kind: 'refused', code: 'batch-too-large' };
  }

  let direct: PreparedContent | undefined;
  if (directText !== undefined) {
    try {
      direct = await prepareContent({ text: directText });
    } catch (error) {
      if (error instanceof RangeError) {
        return { kind: 'refused', code: 'invalid-passage' };
      }
      throw error;
    }
  }

  const texts = new Map<string, string>();
  for (let i = 0; i < digests.length; i += BODIES_PER_READ) {
    const batch = digests.slice(i, i + BODIES_PER_READ);
    for (const [digest, text] of await read(() =>
      readContentTexts(tx, storyId, batch),
    )) {
      texts.set(digest, text);
    }
  }
  if (direct !== undefined) {
    texts.set(direct.digest, direct.text);
  }

  // The same preparation publication runs, so paths, titles and bodies get the same checks.
  const baseEdition = set.base_edition;
  const publicationSequence = set.publication_sequence;
  const edition = prepareEdition({
    storyId,
    // Only names the author in a digest that is thrown away with this edition.
    userId: 'preflight',
    collectionId: set.collection_id,
    operationId: set.admission_id,
    baseEdition,
    built: editionChanges({
      changes: input.passageSelected ? captured.slice(0, -1) : captured,
      passage: sealedPassageOf(
        direct,
        input.passageSelected ? captured.at(-1) : undefined,
      ),
      passagePath: passagePathFor(publicationSequence),
      texts,
    }),
  });

  // The paths the published edition would hold: the base, with only the selection applied.
  const paths = await basePaths(tx, read, set.collection_id, baseEdition);
  for (const change of edition.batch.changes) {
    if (change.kind === 'remove') {
      paths.delete(change.documentId);
    } else if (change.path !== undefined) {
      paths.set(change.documentId, change.path);
    }
  }
  if (pathSetCollision([...paths.values()]) !== undefined) {
    return { kind: 'refused', code: 'path-collision' };
  }

  return {
    kind: 'publishable',
    fingerprint: selectionFingerprint({
      collectionId: set.collection_id,
      baseEdition,
      publicationSequence,
      captured,
    }),
    direct,
  };
}

/** Document id to path for every document of one exact edition, read page by page. */
async function basePaths(
  tx: Tx,
  read: Read,
  collectionId: string,
  edition: number,
): Promise<Map<string, string>> {
  const paths = new Map<string, string>();
  let afterPath: string | undefined;
  do {
    const page = await read(() =>
      listDocumentsAt(tx, {
        ref: { collectionId, edition },
        ...(afterPath === undefined ? {} : { afterPath }),
        // Nothing read here is returned to the caller; the seal's fence decides authority.
        authorize: () => Promise.resolve(),
      }),
    );
    if (page.kind !== 'ok') {
      throw new Error('the base edition is missing');
    }
    for (const document of page.documents) {
      paths.set(document.documentId, document.path);
    }
    afterPath = page.nextAfterPath;
  } while (afterPath !== undefined);
  return paths;
}

function isQueryCanceled(error: unknown): boolean {
  for (
    let e = error as { code?: unknown; cause?: unknown } | undefined;
    e;
    e = e.cause as typeof e
  ) {
    if (e.code === QUERY_CANCELED) {
      return true;
    }
  }
  return false;
}

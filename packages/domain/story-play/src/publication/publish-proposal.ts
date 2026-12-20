import { and, count, desc, eq } from 'drizzle-orm';
import {
  commitManagedEdition,
  getManagedEdition,
  listDocumentsAt,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import { readCaptureForAdmission } from '@offscreen/stories';
import type { Db, Executor } from '@offscreen/db';
import type { StoryPlayConfig, Tx } from '../commands/shared.js';
import {
  putText,
  readTexts,
  prepareText,
  StoryErased,
  type PreparedText,
} from '../text.js';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../db/tables/progression.js';
import {
  storyDocumentClass,
  storyWorkspaceRevision,
} from '../db/tables/records.js';
import { captureSchema } from '../reads/stored.js';
import {
  PASSAGE_UNITS,
  SPOILER_DOCUMENT_LIMIT,
  type Proposal,
} from '../schemas/proposal.js';
import { MEDIA_TYPE, managerOf } from './publish-prepared.js';

async function workspaceText(
  tx: Executor,
  storyId: string,
  stepId: string,
  path: string,
): Promise<string> {
  const [rev] = await tx
    .select({ textId: storyWorkspaceRevision.textId })
    .from(storyWorkspaceRevision)
    .where(
      and(
        eq(storyWorkspaceRevision.stepId, stepId),
        eq(storyWorkspaceRevision.path, path),
      ),
    )
    .orderBy(desc(storyWorkspaceRevision.revision))
    .limit(1);
  const text =
    rev?.textId == null
      ? undefined
      : (await readTexts(tx, storyId, [rev.textId])).get(rev.textId);
  if (text?.state === 'erased') {
    throw new StoryErased(storyId);
  }
  if (text?.state !== 'present') {
    throw new Error(`sealed proposal file ${path} is not readable`);
  }
  return text.text;
}

interface Live {
  readonly documentId: string;
  readonly versionId: string;
}

async function liveDocuments(
  tx: Tx,
  collectionId: string,
  edition: number,
): Promise<Map<string, Live>> {
  const live = new Map<string, Live>();
  let afterPath: string | undefined;
  do {
    const page = await listDocumentsAt(tx, {
      ref: { collectionId, edition },
      ...(afterPath === undefined ? {} : { afterPath }),
      authorize: () => Promise.resolve(),
    });
    if (page.kind !== 'ok') {
      throw new Error('the story Library edition is missing');
    }
    for (const d of page.documents) {
      live.set(d.path, { documentId: d.documentId, versionId: d.versionId });
    }
    afterPath = page.nextAfterPath;
  } while (afterPath !== undefined);
  return live;
}

async function currentEdition(tx: Tx, storyId: string, actorId: string) {
  const { libraryId } = await readCaptureForAdmission(tx, storyId);
  const current = await getManagedEdition(
    tx,
    managerOf(storyId, actorId),
    libraryId,
  );
  if (current.kind !== 'ok') {
    throw new Error('the story Library edition is missing');
  }
  return { library: libraryId, edition: current.edition };
}

export interface StepRow {
  readonly attempt: typeof storyAttempt.$inferSelect;
  readonly step: typeof storyStep.$inferSelect;
}

/** The edition changes the proposal asks for, against the live documents. */
function proposalChanges(
  proposal: Proposal,
  live: Map<string, Live>,
  files: ReadonlyMap<string, string>,
): unknown[] {
  const changes: unknown[] = [];
  for (const p of proposal.publish) {
    const body = files.get(p.file) ?? '';
    const existing = live.get(p.path);
    changes.push(
      existing === undefined
        ? {
            kind: 'create',
            path: p.path,
            title: p.path.split('/').at(-1) ?? p.path,
            mediaType: MEDIA_TYPE,
            body,
          }
        : {
            kind: 'update',
            documentId: existing.documentId,
            expectedVersionId: existing.versionId,
            path: p.path,
            body,
          },
    );
  }
  for (const path of proposal.remove) {
    const existing = live.get(path);
    if (existing !== undefined) {
      changes.push({
        kind: 'remove',
        documentId: existing.documentId,
        expectedVersionId: existing.versionId,
      });
    }
  }
  return changes;
}

/** SP-96: whether a publication would take the Library past its lifetime spoiler bound. */
async function beyondSpoilerLimit(
  tx: Tx,
  library: string,
  proposal: Proposal,
  live: Map<string, Live>,
): Promise<boolean> {
  const added = proposal.publish.filter(
    (p) => p.spoiler && !live.has(p.path),
  ).length;
  const [held] = await tx
    .select({ n: count() })
    .from(storyDocumentClass)
    .where(
      and(
        eq(storyDocumentClass.libraryId, library),
        eq(storyDocumentClass.class, 'spoiler_sensitive'),
      ),
    );
  return (held?.n ?? 0) + added > SPOILER_DOCUMENT_LIMIT;
}

/** SP-96: the check `submit` makes so the Storyteller can correct a proposal before the seal. */
export async function proposalBeyondSpoilerLimit(
  db: Db,
  storyId: string,
  actorId: string,
  proposal: Proposal,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { library, edition } = await currentEdition(tx, storyId, actorId);
    const live = await liveDocuments(tx, library, edition);
    return beyondSpoilerLimit(tx, library, proposal, live);
  });
}

/** Commits the proposal's Library edition and classes the documents it created; returns the edition. */
async function commitLibrary(
  tx: Tx,
  row: StepRow,
  proposal: Proposal,
  at: {
    library: string;
    base: number;
    live: Map<string, Live>;
    files: ReadonlyMap<string, string>;
  },
): Promise<number> {
  const { library, base, live, files } = at;
  const manager = managerOf(row.step.storyId, row.attempt.actorId);
  const prepared = prepareManagedEdition(manager, {
    collectionId: library,
    operationId: row.attempt.id,
    baseEdition: base,
    changes: proposalChanges(proposal, live, files),
  });
  if (prepared.kind !== 'ok') {
    throw new Error(`proposal edition refused: ${prepared.issues.join('; ')}`);
  }
  const committed = await commitManagedEdition(tx, manager, prepared.prepared);
  if (committed.kind !== 'committed' && committed.kind !== 'no-op') {
    throw new Error(`Library edition not committed: ${committed.kind}`);
  }
  if (committed.kind === 'no-op') {
    return base;
  }
  const spoiler = new Map(proposal.publish.map((p) => [p.path, p.spoiler]));
  const known = new Set([...live.values()].map((l) => l.documentId));
  const created = committed.changed.filter((c) => !known.has(c.documentId));
  if (created.length > 0) {
    await tx.insert(storyDocumentClass).values(
      created.map((c) => ({
        libraryId: library,
        documentId: c.documentId,
        class: spoiler.get(c.path) === false ? 'ordinary' : 'spoiler_sensitive',
      })),
    );
  }
  return committed.edition;
}

/** The sealed proposal's texts, read and encoded before the transaction so no codec work runs under a lock. */
export interface SealedTexts {
  readonly passage: PreparedText;
  readonly files: ReadonlyMap<string, string>;
}

export async function readSealedTexts(
  db: Executor,
  step: StepRow['step'],
  proposal: Proposal,
): Promise<SealedTexts> {
  const read = (path: string) => workspaceText(db, step.storyId, step.id, path);
  const files = new Map<string, string>();
  for (const p of proposal.publish) {
    files.set(p.file, await read(p.file));
  }
  const passage =
    'file' in proposal.passage
      ? await read(proposal.passage.file)
      : proposal.passage.text;
  if (passage.length > PASSAGE_UNITS) {
    // SP-194 also binds a passage given as a workspace file; nothing is stored.
    throw new Error('the sealed passage exceeds the passage length limit');
  }
  return { passage: await prepareText(passage), files };
}

/** Publishes the sealed proposal: the Library edition, the classes and the passage, all in `tx`. */
export async function publish(
  tx: Tx,
  config: StoryPlayConfig,
  row: StepRow,
  sealed: { readonly proposal: Proposal; readonly texts: SealedTexts },
): Promise<number> {
  const { proposal, texts } = sealed;
  const { attempt, step } = row;
  const { storyId } = step;
  const current = await currentEdition(tx, storyId, attempt.actorId);
  const { library, edition: base } = current;
  const live = await liveDocuments(tx, library, base);
  if (await beyondSpoilerLimit(tx, library, proposal, live)) {
    throw new Error('invalid proposal: spoiler-limit');
  }
  const edition = await commitLibrary(tx, row, proposal, {
    library,
    base,
    live,
    files: texts.files,
  });
  const number = step.base + 1;
  const { profile, effectiveSettings } = captureSchema.parse(step.capture);
  await tx.insert(storyPassage).values({
    storyId,
    number,
    title: proposal.title ?? '',
    textId: await putText(tx, storyId, texts.passage),
    options: proposal.options,
    provenance: 'generated',
    profileRevision: profile.revision,
    settings: effectiveSettings,
    libraryEdition: edition,
    atHand: proposal.atHand,
    stepId: step.id,
    publishedAt: config.clock().toISOString(),
  });
  await tx
    .update(storyStep)
    .set({ publishedPassage: number })
    .where(eq(storyStep.id, step.id));
  await tx
    .update(storyAttempt)
    .set({ state: 'published', updatedAt: config.clock().toISOString() })
    .where(eq(storyAttempt.id, attempt.id));
  return number;
}

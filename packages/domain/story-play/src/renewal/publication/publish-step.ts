import { and, desc, eq, max } from 'drizzle-orm';
import {
  commitManagedEdition,
  listDocumentsAt,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import { collectionEdition } from '@offscreen/document-collections/db';
import { lockStoryRoot } from '@offscreen/stories';
import { story } from '@offscreen/stories/db';
import {
  clearance,
  closeOperation,
  financeTransaction,
} from '@offscreen/usage/composition';
import { mayPlay } from '../commands/story.js';
import type { StoryPlayConfig, Tx } from '../commands/shared.js';
import { prepareText, putText } from '../content/write.js';
import { readTexts } from '../content/read.js';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../db/tables/progression.js';
import {
  storyDocumentClass,
  storyWorkspaceRevision,
} from '../db/tables/records.js';
import { checkProposal, type Proposal } from '../schemas/proposal.js';
import { MEDIA_TYPE, managerOf } from './publish-prepared.js';

export type PublishOutcome =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'fenced' }
  | { readonly state: 'cancelled' }
  | { readonly state: 'pending' }
  | { readonly state: 'refused' };

/** Thrown inside the transaction so nothing publishes until Usage clears the operation (SP-80). */
class NotYetClear extends Error {
  constructor() {
    super('the step is not yet clear');
    this.name = 'NotYetClear';
  }
}
class Cancelled extends Error {
  constructor() {
    super('the operation was closed as failed');
    this.name = 'Cancelled';
  }
}

async function workspaceText(
  tx: Tx,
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

async function currentEdition(tx: Tx, storyId: string) {
  const [root] = await tx
    .select({ library: story.managedCollectionId })
    .from(story)
    .where(eq(story.id, storyId));
  if (root === undefined) {
    throw new Error(`story ${storyId} is missing`);
  }
  const [row] = await tx
    .select({ edition: max(collectionEdition.edition) })
    .from(collectionEdition)
    .where(eq(collectionEdition.collectionId, root.library));
  return { library: root.library, edition: row?.edition ?? 0 };
}

/** Steps 4 of the algorithm: the Library edition, the classes and the passage, all in `tx`. */
async function publish(
  tx: Tx,
  config: StoryPlayConfig,
  row: {
    attempt: typeof storyAttempt.$inferSelect;
    step: typeof storyStep.$inferSelect;
  },
  proposal: Proposal,
): Promise<number> {
  const { attempt, step } = row;
  const { storyId } = step;
  const { library, edition: base } = await currentEdition(tx, storyId);
  const live = await liveDocuments(tx, library, base);
  const passageText =
    'file' in proposal.passage
      ? await workspaceText(tx, storyId, step.id, proposal.passage.file)
      : proposal.passage.text;

  const changes: unknown[] = [];
  for (const p of proposal.publish) {
    const body = await workspaceText(tx, storyId, step.id, p.file);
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
  const manager = managerOf(storyId, attempt.actorId);
  const prepared = prepareManagedEdition(manager, {
    collectionId: library,
    operationId: attempt.id,
    baseEdition: base,
    changes,
  });
  if (prepared.kind !== 'ok') {
    throw new Error(`proposal edition refused: ${prepared.issues.join('; ')}`);
  }
  const committed = await commitManagedEdition(tx, manager, prepared.prepared);
  if (committed.kind !== 'committed' && committed.kind !== 'no-op') {
    throw new Error(`Library edition not committed: ${committed.kind}`);
  }
  if (committed.kind === 'committed') {
    const spoiler = new Map(proposal.publish.map((p) => [p.path, p.spoiler]));
    const created = committed.changed.filter(
      (c) => ![...live.values()].some((l) => l.documentId === c.documentId),
    );
    if (created.length > 0) {
      await tx.insert(storyDocumentClass).values(
        created.map((c) => ({
          libraryId: library,
          documentId: c.documentId,
          class:
            spoiler.get(c.path) === false ? 'ordinary' : 'spoiler_sensitive',
        })),
      );
    }
  }
  const number = step.base + 1;
  const capture = step.capture as {
    profile?: { revision?: number };
    effectiveSettings?: unknown;
  };
  await tx.insert(storyPassage).values({
    storyId,
    number,
    title: proposal.title ?? '',
    textId: await putText(tx, storyId, await prepareText(passageText)),
    options: proposal.options,
    provenance: 'generated',
    profileRevision: capture.profile?.revision ?? null,
    settings: capture.effectiveSettings ?? {},
    libraryEdition: committed.kind === 'committed' ? committed.edition : base,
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

/** SP-80 to SP-85: publishes the sealed proposal of an attempt, once, in one finance transaction. */
export async function publishStep(
  config: StoryPlayConfig,
  attemptId: string,
  execution: string,
): Promise<PublishOutcome> {
  const outcome: { value?: PublishOutcome; storyId?: string } = {};
  try {
    const result = await financeTransaction(config.db, async (tx, fin) => {
      const [first] = await tx
        .select({ storyId: storyStep.storyId })
        .from(storyAttempt)
        .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
        .where(eq(storyAttempt.id, attemptId));
      if (first === undefined) {
        outcome.value = { state: 'refused' };
        return;
      }
      outcome.storyId = first.storyId;
      await lockStoryRoot(tx, first.storyId);
      const [row] = await tx
        .select({ attempt: storyAttempt, step: storyStep })
        .from(storyAttempt)
        .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
        .where(eq(storyAttempt.id, attemptId))
        .for('update', { of: storyAttempt });
      if (row === undefined) {
        outcome.value = { state: 'refused' };
        return;
      }
      const { attempt, step } = row;
      if (step.publishedPassage !== null) {
        outcome.value = { state: 'published', passage: step.publishedPassage };
        return;
      }
      if (attempt.state !== 'sealed' || attempt.executionRef !== execution) {
        outcome.value = { state: 'refused' };
        return;
      }
      if (!(await mayPlay(tx, { userId: attempt.actorId }, step.storyId))) {
        await tx
          .update(storyAttempt)
          .set({ state: 'fenced', updatedAt: config.clock().toISOString() })
          .where(eq(storyAttempt.id, attempt.id));
        const closed = await closeOperation(tx, fin, {
          operationId: attempt.operationId,
          execution,
          outcome: 'failed',
        });
        if (closed.status !== 'closed') {
          throw new Error(`fenced close refused: ${closed.status}`);
        }
        outcome.value = { state: 'fenced' };
        return;
      }
      const parsed = checkProposal(attempt.proposal);
      if (!parsed.ok) {
        throw new Error('the sealed proposal does not parse');
      }
      const number = await publish(tx, config, row, parsed.proposal);
      const closed = await closeOperation(tx, fin, {
        operationId: attempt.operationId,
        execution,
        outcome: 'delivered',
      });
      if (closed.status === 'conflict') {
        throw new Cancelled();
      }
      if (closed.status !== 'closed') {
        throw new Error(`delivered close refused: ${closed.status}`);
      }
      if ((await clearance(tx, attempt.operationId)).status === 'blocked') {
        throw new NotYetClear();
      }
      outcome.value = { state: 'published', passage: number };
    });
    if (result.status === 'commitUnknown') {
      throw new Error('the publication outcome is unknown; publish again');
    }
    if (result.status !== 'committed') {
      throw new Error(`publication not committed: ${result.status}`);
    }
  } catch (error) {
    if (error instanceof NotYetClear) {
      return { state: 'pending' };
    }
    if (error instanceof Cancelled) {
      return { state: 'cancelled' };
    }
    throw error;
  }
  const value = outcome.value ?? { state: 'refused' as const };
  if (value.state === 'published' && outcome.storyId !== undefined) {
    try {
      await config.notify(outcome.storyId);
    } catch {
      // A lost notice is only a refresh hint.
    }
  }
  return value;
}

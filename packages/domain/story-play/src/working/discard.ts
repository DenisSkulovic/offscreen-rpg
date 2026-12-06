import { FilesystemError } from '@mastra/core/workspace';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence } from '../attempts/fence.js';
import { recordEffect, type Invocation } from '../effects/effects.js';
import { EffectHeldError, insertReceipt, lookupReceipt } from './receipts.js';
import {
  allocateRevision,
  appendRevision,
  commitRevision,
  pointFile,
} from './revisions.js';
import type { Selection } from './capture.js';
import { toWorkingPath, type WorkingArea } from './views.js';

export type DiscardRefusalCode = 'path_occupied' | 'no-change' | 'invalid-path';

/** Recoverable, known-no-effect: nothing changed. */
export class DiscardRefusal extends FilesystemError {
  constructor(code: DiscardRefusalCode, path: string) {
    super(code, code, path);
    this.name = 'DiscardRefusal';
  }
}

export interface DiscardOptions {
  readonly db: Db;
  readonly storyId: string;
  readonly setId: string;
  readonly area: WorkingArea;
  readonly fence: Fence;
  readonly invocation: Invocation;
}

type FileRow = {
  document_id: string;
  state: string;
  path: string;
  base_version_id: string | null;
  base_path: string | null;
};

/**
 * Pure occupancy rule: restoring a base document at `basePath` is refused when another live
 * document sits at that path, at an ancestor of it (a file), or under it (a directory).
 */
export function occupiesBasePath(
  livePaths: readonly string[],
  basePath: string,
): boolean {
  return livePaths.some(
    (p) =>
      p === basePath ||
      basePath.startsWith(`${p}/`) ||
      p.startsWith(`${basePath}/`),
  );
}

/**
 * `discard(…)` (WSP E2 §4): the row is kept with `state = discarded` and a new revision. A
 * new document disappears and its path is freed; a changed, moved or removed base document
 * shows its base again at its base path, unless another live document occupies it
 * (`path_occupied`, nothing changes). Selection is `{path}` for a live document or
 * `{removed: basePath}` for a tombstone. Shape of every other writer: tx, shared content
 * scope lock, fence, set lock and `revision_seq + 1`, receipt, apply, effect row, receipt.
 */
export async function discardChange(
  options: DiscardOptions,
  selection: Selection,
): Promise<void> {
  const { db, storyId, setId, area, fence, invocation } = options;
  const shown = 'removed' in selection ? selection.removed : selection.path;
  const refuse = async (error: unknown): Promise<never> => {
    if (error instanceof FilesystemError || error instanceof EffectHeldError) {
      invocation.observe({
        kind: 'known-no-effect',
        reason: (error as Error).name,
      });
      if (!(error instanceof EffectHeldError)) {
        try {
          await db.transaction(async (tx) => {
            await lockContentScopeShared(tx, storyId);
            const grant = await fence(tx);
            await recordEffect(tx, {
              attemptId: grant.attemptId,
              invocation,
              status: 'recoverable',
            });
          });
        } catch (cause) {
          if (!(cause instanceof AuthorityDenied)) throw cause;
        }
      }
    }
    throw error;
  };
  const logical = toWorkingPath(
    shown.replace(/^\/?(story|scratch)(?=\/|$)/, ''),
  );
  if (logical === undefined || logical === '')
    return refuse(new DiscardRefusal('invalid-path', shown));
  try {
    await db.transaction(async (tx) => {
      await lockContentScopeShared(tx, storyId);
      const grant = await fence(tx);
      const { revisionSeq } = await allocateRevision(
        tx,
        setId,
        grant.attemptId,
        storyId,
      );
      const replay = await lookupReceipt(
        tx,
        setId,
        invocation.effectKey,
        invocation.intentSha256,
      );
      if (replay.kind === 'different')
        throw new EffectHeldError(invocation.effectKey);
      if (replay.kind === 'same') return;
      const target = await findTarget(tx, setId, area, selection, logical);
      if (target === undefined) throw new DiscardRefusal('no-change', shown);
      if (target.base_path !== null && area === 'candidate') {
        const live = await livePaths(tx, setId, area, target.document_id);
        if (occupiesBasePath(live, target.base_path))
          throw new DiscardRefusal('path_occupied', shown);
      }
      await appendRevision(tx, {
        setId,
        storyId,
        documentId: target.document_id,
        revisionSeq,
        state: 'discarded',
        digest: null,
      });
      await pointFile(tx, {
        setId,
        documentId: target.document_id,
        revisionSeq,
        state: 'discarded',
        path: target.path,
      });
      await commitRevision(tx, setId, revisionSeq);
      await recordEffect(tx, {
        attemptId: grant.attemptId,
        invocation,
        status: 'ok',
        receiptRef: invocation.effectKey,
      });
      await insertReceipt(
        tx,
        setId,
        invocation.effectKey,
        invocation.intentSha256,
        {
          kind: 'delete',
          path: target.base_path ?? logical,
          revision: revisionSeq,
          digest: null,
        },
      );
    });
  } catch (error) {
    return refuse(error);
  }
  invocation.observe({ kind: 'known-applied' });
}

async function findTarget(
  tx: Tx,
  setId: string,
  area: WorkingArea,
  selection: Selection,
  logical: string,
): Promise<FileRow | undefined> {
  const byBase = 'removed' in selection;
  const { rows } = await tx.execute<FileRow>(sql`
    select f.document_id, f.state, f.path, f.base_version_id, v.path as base_path
    from working_file f
    left join collection_document_version v on v.version_id = f.base_version_id
    where f.working_set_id = ${setId} and f.area = ${area}
      and ${
        byBase
          ? sql`f.state = 'removed' and v.path = ${logical}`
          : sql`f.state = 'live' and f.path = ${logical}`
      }
    for update of f`);
  return rows[0];
}

async function livePaths(
  tx: Tx,
  setId: string,
  area: WorkingArea,
  exceptDocumentId: string,
): Promise<string[]> {
  const { rows } = await tx.execute<{ path: string }>(sql`
    select path from working_file
    where working_set_id = ${setId} and area = ${area} and state = 'live'
      and document_id <> ${exceptDocumentId}::uuid`);
  return rows.map((r) => r.path);
}

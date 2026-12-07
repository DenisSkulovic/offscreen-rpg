import { createHash } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence } from '../attempts/fence.js';
import { canonicalIntentJson, type JsonValue } from '../admission/intent.js';
import {
  contentFailureClass,
  prepareContent,
  putContent,
  type PreparedContent,
} from '../content/content.js';
import { storyPlayAttempt, storyRetainedDraft } from '../db/tables.js';
import {
  checkDraftCapacity,
  loadActiveDrafts,
  type ActiveDraft,
} from '../drafts/capacity.js';
import { recordEffect, type Invocation } from '../effects/effects.js';
import {
  captureSelected,
  CaptureRefusal,
  type CapturedChange,
  type Selection,
} from '../working/capture.js';
import { publishedPassageIds, splitMountPath } from '../working/move.js';
import {
  EffectHeldError,
  insertReceipt,
  isRolledBackConflict,
  lookupReceipt,
} from '../working/receipts.js';
import { refusalOf } from '../working/tools.js';
import { effectiveDocuments, toWorkingPath } from '../working/views.js';
import type { WriterPurpose } from './policy.js';
import type { Proposal } from './proposal.js';

const MEDIA_TYPE = 'text/plain; charset=utf-8';

export type SealRefusalCode =
  | 'passage-not-allowed'
  | 'passage-required'
  | 'intentions-not-allowed'
  | 'intentions-required'
  | 'passage-outside-candidate'
  | 'invalid-path'
  | 'unknown-mount'
  | 'invalid-passage'
  | 'published-passage'
  | 'retain-not-found'
  | 'duplicate-retain'
  | 'duplicate-release'
  | 'unknown-draft'
  | 'draft-path-active'
  | 'purpose-mismatch'
  | 'base-edition-mismatch'
  | 'draft-count'
  | 'draft-bytes';

/** A recoverable, known-no-effect refusal of the proposal: nothing is stored. */
export class SealRefusal extends Error {
  constructor(readonly code: SealRefusalCode) {
    super(code);
    this.name = 'SealRefusal';
  }
}

type Passage =
  | { readonly kind: 'direct'; readonly text: string }
  | { readonly kind: 'selected-file'; readonly path: string };

/** Purpose validation of the proposal shape (the strict schema already enforces it at the tool). */
export function validateShape(
  purpose: WriterPurpose,
  proposal: Proposal,
): void {
  const record = proposal as Record<string, unknown>;
  const passage = record.passage;
  const intentions = record.offeredIntentions;
  if (purpose === 'initialization') {
    if (passage !== undefined) throw new SealRefusal('passage-not-allowed');
    if (intentions !== undefined)
      throw new SealRefusal('intentions-not-allowed');
    return;
  }
  if (passage === undefined) throw new SealRefusal('passage-required');
  if (
    !Array.isArray(intentions) ||
    intentions.length < 1 ||
    intentions.length > 4
  )
    throw new SealRefusal('intentions-required');
}

/** `/story/a.md` → candidate `a.md`; any other mount or a malformed path is refused. */
function candidatePath(path: string): string {
  const mount = splitMountPath(path);
  if (mount === undefined) throw new SealRefusal('unknown-mount');
  const logical = toWorkingPath(mount.rest);
  if (logical === undefined || logical === '')
    throw new SealRefusal('invalid-path');
  return logical;
}

/**
 * The selections of one proposal for `captureSelected`: the changes in order, then (for a
 * selected-file passage) the passage file as the last entry, so selecting the same document
 * twice is `duplicate-document`. A scratch path is `scratch-path`; a passage path outside
 * `/story` is `passage-outside-candidate`.
 */
export function proposalSelections(proposal: Proposal): {
  readonly selections: Selection[];
  readonly passageSelected: boolean;
} {
  const selections = proposal.changes.map((entry): Selection => {
    const shown = 'removed' in entry ? entry.removed : entry.path;
    const mount = splitMountPath(shown);
    if (mount === undefined) throw new SealRefusal('unknown-mount');
    if (mount.area === 'scratch')
      throw new CaptureRefusal('scratch-path', entry);
    const logical = candidatePath(shown);
    return 'removed' in entry
      ? { removed: logical }
      : { path: `/story/${logical}` };
  });
  const passage = (proposal as { passage?: Passage }).passage;
  if (passage?.kind !== 'selected-file')
    return { selections, passageSelected: false };
  if (splitMountPath(passage.path)?.area !== 'candidate')
    throw new SealRefusal('passage-outside-candidate');
  selections.push({ path: `/story/${candidatePath(passage.path)}` });
  return { selections, passageSelected: true };
}

/** Pure: no selected change or passage touches an earlier publication's passage. */
export function refusePublishedPassages(
  captured: readonly CapturedChange[],
  published: ReadonlySet<string>,
): void {
  if (captured.some((c) => published.has(c.documentId)))
    throw new SealRefusal('published-passage');
}

/** Pure: duplicate retain paths and release ids are refused. */
export function validateDraftLists(
  retainPaths: readonly string[],
  release: readonly string[],
): void {
  if (new Set(retainPaths).size !== retainPaths.length)
    throw new SealRefusal('duplicate-retain');
  if (new Set(release).size !== release.length)
    throw new SealRefusal('duplicate-release');
}

/** Pure: capacity of the active draft set after the release and the retain. */
export function validateDraftCapacity(
  active: readonly ActiveDraft[],
  release: readonly string[],
  retainBytes: readonly number[],
): void {
  const known = new Set(active.map((d) => d.id));
  if (release.some((id) => !known.has(id)))
    throw new SealRefusal('unknown-draft');
  const violation = checkDraftCapacity({ active, release, retainBytes });
  if (violation !== undefined) throw new SealRefusal(violation);
}

/**
 * Pure: a retained path may not equal an active draft's path unless this proposal releases
 * that draft (the /drafts mount would otherwise hold two bodies at one path).
 */
export function validateDraftPaths(
  active: readonly { readonly id: string; readonly path: string }[],
  retainPaths: readonly string[],
  release: readonly string[],
): void {
  const released = new Set(release);
  const held = new Set(
    active.filter((d) => !released.has(d.id)).map((d) => d.path),
  );
  if (retainPaths.some((p) => held.has(p)))
    throw new SealRefusal('draft-path-active');
}

/** Pure: the locked rows must agree with the context the seal was composed for. */
export function validateSealContext(
  ctx: { readonly purpose: string; readonly baseEdition: number },
  locked: { readonly purpose: string; readonly baseEdition: number },
): void {
  if (ctx.purpose !== locked.purpose) throw new SealRefusal('purpose-mismatch');
  if (ctx.baseEdition !== locked.baseEdition)
    throw new SealRefusal('base-edition-mismatch');
}

export interface SealedPassage {
  readonly kind: 'direct' | 'selected-file';
  /** Direct: the story content digest. Selected file: the live body's digest. */
  readonly digest: string;
  readonly documentId: string | null;
  readonly baseVersionId: string | null;
  readonly path: string | null;
  readonly revision: number | null;
}

export interface SealedProposal {
  readonly purpose: WriterPurpose;
  readonly baseEdition: number;
  readonly changes: readonly CapturedChange[];
  readonly passage: SealedPassage | null;
  readonly offeredIntentions: JsonValue;
  readonly privateRetain: readonly {
    readonly path: string;
    readonly digest: string;
    readonly byteLength: number;
  }[];
  readonly releaseDrafts: readonly string[];
}

/** sha256 of the canonical JSON of the sealed fields (R1-12). */
export function sealedDigestOf(
  identity: { storyId: string; attemptId: string },
  sealed: SealedProposal,
): string {
  const json = canonicalIntentJson({
    story_id: identity.storyId,
    attempt_id: identity.attemptId,
    purpose: sealed.purpose,
    base_edition: sealed.baseEdition,
    selection: sealed.changes as unknown as JsonValue,
    passage: sealed.passage as unknown as JsonValue,
    offeredIntentions: sealed.offeredIntentions,
    privateRetain: sealed.privateRetain as unknown as JsonValue,
    releaseDrafts: sealed.releaseDrafts,
  });
  return createHash('sha256').update(json, 'utf8').digest('hex');
}

export interface SealContext {
  readonly db: Db;
  readonly storyId: string;
  readonly attemptId: string;
  readonly setId: string;
  readonly purpose: WriterPurpose;
  readonly baseEdition: number;
  readonly fence: Fence;
}

/**
 * `sealProposal` (CHANGE item 2, R1-12): one transaction. Shared content scope lock, fence,
 * `working_set FOR UPDATE`, receipt lookup, capture, validation, content, attempt `sealed`,
 * effect row and receipt. A refusal is known-no-effect and recoverable. A lost
 * acknowledgement is resolved by `resolveWorkingEffect` from the seal receipt.
 */
export async function sealProposal(
  ctx: SealContext,
  proposal: Proposal,
  invocation: Invocation,
): Promise<{ readonly sealed: string }> {
  let sealedDigest: string;
  try {
    validateShape(ctx.purpose, proposal);
    const { selections, passageSelected } = proposalSelections(proposal);
    const passageIn = (proposal as { passage?: Passage }).passage;
    let direct: PreparedContent | undefined;
    if (passageIn?.kind === 'direct') {
      try {
        direct = await prepareContent({ text: passageIn.text });
      } catch (error) {
        if (error instanceof RangeError)
          throw new SealRefusal('invalid-passage');
        throw error;
      }
    }
    sealedDigest = await ctx.db.transaction(async (tx) => {
      await lockContentScopeShared(tx, ctx.storyId);
      const grant = await ctx.fence(tx);
      const { rows } = await tx.execute<{
        attempt_id: string;
        status: string;
        revision_seq: string | number;
        base_edition: number;
        purpose: string;
      }>(sql`
        select ws.attempt_id, ws.status, ws.revision_seq, ws.base_edition, ad.purpose
        from working_set ws
        join story_play_attempt at on at.id = ws.attempt_id
        join story_play_admission ad on ad.id = at.admission_id
        where ws.id = ${ctx.setId} for update of ws`);
      const set = rows[0];
      if (
        set === undefined ||
        set.attempt_id !== grant.attemptId ||
        set.status !== 'open'
      )
        throw new AuthorityDenied();
      const replay = await lookupReceipt(
        tx,
        ctx.setId,
        invocation.effectKey,
        invocation.intentSha256,
      );
      if (replay.kind === 'different')
        throw new EffectHeldError(invocation.effectKey);
      if (replay.kind === 'same') return replay.result.digest ?? '';
      validateSealContext(ctx, {
        purpose: set.purpose,
        baseEdition: Number(set.base_edition),
      });

      const captured = await captureSelected(tx, ctx.setId, selections);
      const changes = passageSelected ? captured.slice(0, -1) : captured;
      const passageChange = passageSelected ? captured.at(-1) : undefined;
      refusePublishedPassages(
        captured,
        await publishedPassageIds(
          tx,
          ctx.storyId,
          captured.map((c) => c.documentId),
        ),
      );

      const retainIn = proposal.privateRetain;
      validateDraftLists(retainIn, proposal.releaseDrafts);
      const retained = await resolveRetained(tx, ctx.setId, retainIn);
      const activePaths = await tx
        .select({ id: storyRetainedDraft.id, path: storyRetainedDraft.path })
        .from(storyRetainedDraft)
        .where(
          and(
            eq(storyRetainedDraft.storyId, ctx.storyId),
            isNull(storyRetainedDraft.releasedAtSequence),
          ),
        );
      validateDraftPaths(activePaths, retainIn, proposal.releaseDrafts);
      validateDraftCapacity(
        await loadActiveDrafts(tx, ctx.storyId),
        proposal.releaseDrafts,
        retained.map((r) => r.byteLength),
      );

      let passage: SealedPassage | null = null;
      if (direct !== undefined) {
        await putContent(tx, ctx.storyId, direct, MEDIA_TYPE, 'authoritative');
        passage = {
          kind: 'direct',
          digest: direct.digest,
          documentId: null,
          baseVersionId: null,
          path: null,
          revision: null,
        };
      } else if (passageChange !== undefined) {
        passage = {
          kind: 'selected-file',
          digest: passageChange.bodySha256 ?? '',
          documentId: passageChange.documentId,
          baseVersionId: passageChange.baseVersionId,
          path: passageChange.path,
          revision: passageChange.revision,
        };
      }
      const sealed: SealedProposal = {
        purpose: ctx.purpose,
        baseEdition: ctx.baseEdition,
        changes,
        passage,
        offeredIntentions:
          (proposal as { offeredIntentions?: JsonValue }).offeredIntentions ??
          null,
        privateRetain: retained,
        releaseDrafts: proposal.releaseDrafts,
      };
      const digest = sealedDigestOf(ctx, sealed);
      await tx
        .update(storyPlayAttempt)
        .set({
          status: 'sealed',
          sealedDigest: digest,
          sealedProposal: sealed,
        })
        .where(eq(storyPlayAttempt.id, grant.attemptId));
      await recordEffect(tx, {
        attemptId: grant.attemptId,
        invocation,
        status: 'ok',
        receiptRef: invocation.effectKey,
        resultDigest: digest,
      });
      await insertReceipt(
        tx,
        ctx.setId,
        invocation.effectKey,
        invocation.intentSha256,
        {
          kind: 'seal',
          path: '',
          revision: Number(set.revision_seq),
          digest,
        },
      );
      return digest;
    });
  } catch (error) {
    throw await refuse(ctx, invocation, error);
  }
  invocation.observe({ kind: 'known-applied' });
  return { sealed: sealedDigest };
}

async function resolveRetained(
  tx: Tx,
  setId: string,
  paths: readonly string[],
): Promise<SealedProposal['privateRetain']> {
  const out: { path: string; digest: string; byteLength: number }[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    const mount = splitMountPath(path);
    if (mount === undefined) throw new SealRefusal('unknown-mount');
    const logical = toWorkingPath(mount.rest);
    if (logical === undefined || logical === '')
      throw new SealRefusal('invalid-path');
    const key = `${mount.area}:${logical}`;
    if (seen.has(key)) throw new SealRefusal('duplicate-retain');
    seen.add(key);
    const [doc] = await effectiveDocuments(tx, setId, mount.area, {
      path: logical,
    });
    // Only an exact working body is a retainable snapshot (an untouched base document is not).
    if (doc === undefined || doc.origin !== 'working')
      throw new SealRefusal('retain-not-found');
    out.push({ path, digest: doc.digest, byteLength: doc.byteLength });
  }
  return out;
}

/**
 * Maps a failure to the owner's refusal. A known refusal is known-no-effect (the
 * transaction rolled back) and is recorded as a short receipt-less effect; anything else
 * is rethrown with no fact, so the invocation is `unknown`.
 */
async function refuse(
  ctx: SealContext,
  invocation: Invocation,
  error: unknown,
): Promise<unknown> {
  let refusal: LocalToolRefusal | undefined;
  if (error instanceof SealRefusal)
    refusal = new LocalToolRefusal('recoverable', error.code);
  else if (contentFailureClass(error) === 'content-erased')
    refusal = new LocalToolRefusal('recoverable', 'content-erased');
  else if (contentFailureClass(error) === 'corrupt')
    refusal = new LocalToolRefusal('failed', 'corrupt');
  else if (contentFailureClass(error) === 'busy')
    // Codec saturation: raised before or inside the transaction, never by its commit.
    refusal = new LocalToolRefusal('recoverable', 'busy');
  else if (isRolledBackConflict(error))
    // Deadlock or serialization failure: the server rolled the transaction back, nothing applied.
    refusal = new LocalToolRefusal('recoverable', 'busy');
  else refusal = refusalOf(error);
  if (refusal === undefined) return error;
  invocation.observe({ kind: 'known-no-effect', reason: refusal.code });
  if (refusal.refusal !== 'denied' && !(error instanceof EffectHeldError)) {
    try {
      await ctx.db.transaction(async (tx) => {
        await lockContentScopeShared(tx, ctx.storyId);
        const grant = await ctx.fence(tx);
        await recordEffect(tx, {
          attemptId: grant.attemptId,
          invocation,
          status: refusal.refusal === 'failed' ? 'failed' : 'recoverable',
        });
      });
    } catch (cause) {
      if (!(cause instanceof AuthorityDenied)) return cause;
    }
  }
  return refusal;
}

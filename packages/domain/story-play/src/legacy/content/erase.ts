import {
  CHAIN_POLICY,
  encodeDelta,
  encodeFull,
  type Frame,
} from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { scopeKey } from './locks.js';
import { erasureKeepsBound, erasureMayReencode } from './policy.js';
import { contentTextOf, readContentTexts, textArray } from './read.js';
import { byDigest, lockRows, storedBase } from './write.js';

export type EraseResult =
  | { readonly kind: 'erased'; readonly reencoded: number }
  | { readonly kind: 'already-erased' }
  | { readonly kind: 'absent' };

/**
 * Erases one digest of one story in its own transaction (never inside one that holds
 * domain or content locks). Order: exclusive scope lock; the story's funded and affected
 * attempts (marked `erasure_pending_at` for history deletion), then affected working sets,
 * both in id order; the target's base, the target, then its live direct dependents in
 * digest order (at most K). Each dependent is re-encoded against the base, or as a full
 * frame when the base is erased or absent, at its cap, class-forbidden, or the new chain
 * bytes would exceed the stored value. Invariant I-1: no live row keeps an erased base.
 */
export async function eraseContent(
  db: Db,
  storyId: string,
  digest: string,
): Promise<EraseResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${scopeKey(storyId)})`);

    const { rows: depRows } = await tx.execute<{ digest: string }>(sql`
      select digest from story_play_content
      where story_id = ${storyId} and base_digest = ${digest} and erased_at is null`);
    const affected = [digest, ...depRows.map((r) => r.digest)];
    const { rows: attemptRows } = await tx.execute<{ id: string }>(sql`
      select distinct s.attempt_id as id
      from story_play_working_revision r
      join working_set s on s.id = r.working_set_id
      where r.story_id = ${storyId} and r.content_digest = any(${textArray(affected)})
      order by 1`);
    const attemptIds = attemptRows.map((r) => r.id);
    // The affected attempts, and every funded attempt of the story: any of their Temporal
    // histories may carry the bytes, with or without a working revision (shared contracts §3.3).
    const { rows: lockedAttempts } = await tx.execute<{ id: string }>(sql`
      select a.id from story_play_attempt a
      join story_play_admission m on m.id = a.admission_id
      where m.story_id = ${storyId}
        and (a.usage_operation_id is not null
          or a.id = any(${sql.param(attemptIds)}::uuid[]))
      order by a.id for no key update of a`);
    if (attemptIds.length > 0) {
      await tx.execute(sql`
        select id from working_set
        where attempt_id = any(${sql.param(attemptIds)}::uuid[]) order by id for no key update`);
    }

    // The exclusive scope lock freezes every chain edge, so the base digest is read plainly
    // and the rows are then locked in the CHANGE order: base, then target.
    const { rows: edge } = await tx.execute<{
      base_digest: string | null;
      erased: boolean;
    }>(sql`
      select base_digest, erased_at is not null as erased from story_play_content
      where story_id = ${storyId} and digest = ${digest}`);
    if (edge[0] === undefined) {
      return { kind: 'absent' } as const;
    }
    if (edge[0].erased) {
      return { kind: 'already-erased' } as const;
    }
    // Ancestor first: the base, then the target, then the dependents.
    const parentRow =
      edge[0].base_digest === null
        ? undefined
        : (
            await lockRows(tx, storyId, [edge[0].base_digest], 'no key update')
          ).get(edge[0].base_digest);
    const targetRow = (await lockRows(tx, storyId, [digest], 'update')).get(
      digest,
    );
    if (targetRow === undefined) {
      return { kind: 'absent' } as const;
    }
    if (targetRow.erased) {
      return { kind: 'already-erased' } as const;
    }
    const dependents = await lockRows(
      tx,
      storyId,
      depRows.map((r) => r.digest).sort(byDigest),
      'update',
    );

    const parentText =
      parentRow !== undefined && !parentRow.erased
        ? (await readContentTexts(tx, storyId, [parentRow.digest])).get(
            parentRow.digest,
          )
        : undefined;
    const dependentTexts = await readContentTexts(tx, storyId, [
      ...dependents.keys(),
    ]);
    const parent = await storedBase(tx, storyId, parentRow);
    // The target stops counting as the parent's live dependent once it is a tombstone.
    let parentCount = parent === undefined ? 0 : parent.liveDependents - 1;
    let reencoded = 0;
    for (const dep of [...dependents.values()].sort((a, b) =>
      byDigest(a.digest, b.digest),
    )) {
      if (dep.erased) {
        continue;
      }
      const text = contentTextOf(dependentTexts, dep.digest);
      const textBytes = Buffer.byteLength(text, 'utf8');
      let frame: Frame | undefined;
      let newBase: string | null = null;
      let depth = 0;
      let chainBytes = 0;
      if (
        parent !== undefined &&
        parentText !== undefined &&
        erasureMayReencode(
          parent,
          {
            class: dep.class,
            depth: dep.depth,
            chainBytes: dep.chainBytes,
            textBytes,
          },
          parentCount,
          CHAIN_POLICY,
        )
      ) {
        const delta = await encodeDelta(text, parentText);
        if (
          erasureKeepsBound(
            parent,
            delta.payload.length,
            dep.chainBytes,
            parent.depth + 1,
            dep.depth,
          )
        ) {
          frame = delta;
          newBase = parent.digest;
          depth = parent.depth + 1;
          chainBytes = parent.chainBytes + delta.payload.length;
          parentCount += 1;
        }
      }
      frame ??= await encodeFull(text);
      await tx.execute(sql`
        update story_play_content
        set encoding = ${frame.encoding}, base_digest = ${newBase}, depth = ${depth},
            chain_bytes = ${chainBytes}, payload = ${frame.payload}
        where story_id = ${storyId} and digest = ${dep.digest}`);
      reencoded += 1;
    }
    await tx.execute(sql`
      update story_play_content
      set payload = null, base_digest = null, erased_at = now()
      where story_id = ${storyId} and digest = ${digest}`);
    if (lockedAttempts.length > 0) {
      await tx.execute(sql`
        update story_play_attempt set erasure_pending_at = now()
        where id = any(${sql.param(lockedAttempts.map((r) => r.id))}::uuid[])`);
    }
    return { kind: 'erased', reencoded } as const;
  });
}

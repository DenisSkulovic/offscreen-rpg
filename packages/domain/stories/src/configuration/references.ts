import { and, eq } from 'drizzle-orm';
import {
  requireAdoptableEdition,
  type Actor,
} from '@offscreen/document-collections';
import { collectionEdition } from '@offscreen/document-collections/db';
import type { Tx } from '@offscreen/db';
import { deriveAlias } from './alias.js';
import type { ReferenceInput } from '../stories/schemas.js';

export interface ResolvedReference {
  readonly collectionId: string;
  readonly edition: number;
  readonly alias: string;
}

/**
 * Resolves the requested references for a new configuration revision.
 * Unchanged references (same collection and edition as `carried`) keep their
 * edition and alias with no source recheck. New or changed ones are admitted
 * with `requireAdoptableEdition` under source-root locks taken in sorted
 * collection-id order, then get a server-derived alias in request order.
 * Returns the request position of the first source that is not adoptable instead of references.
 */
export async function resolveReferences(
  tx: Tx,
  actor: Actor,
  requested: readonly ReferenceInput[],
  carried: ReadonlyMap<string, { edition: number; alias: string }>,
): Promise<ResolvedReference[] | { readonly unavailableAt: number }> {
  const kept = new Map<string, ResolvedReference>();
  const fresh: ReferenceInput[] = [];
  for (const ref of requested) {
    const previous = carried.get(ref.collectionId);
    if (previous?.edition === ref.edition) {
      kept.set(ref.collectionId, { ...ref, alias: previous.alias });
    } else {
      fresh.push(ref);
    }
  }

  const sorted = [...fresh].sort((a, b) => {
    if (a.collectionId === b.collectionId) {
      return 0;
    }
    return a.collectionId < b.collectionId ? -1 : 1;
  });
  const titles = new Map<string, string>();
  for (const ref of sorted) {
    const admitted = await requireAdoptableEdition(tx, actor, ref);
    if (admitted.kind !== 'ok') {
      return { unavailableAt: requested.indexOf(ref) };
    }
    const [row] = await tx
      .select({ title: collectionEdition.title })
      .from(collectionEdition)
      .where(
        and(
          eq(collectionEdition.collectionId, ref.collectionId),
          eq(collectionEdition.edition, ref.edition),
        ),
      );
    if (row === undefined) {
      return { unavailableAt: requested.indexOf(ref) };
    }
    titles.set(ref.collectionId, row.title);
  }

  const taken = new Set([...kept.values()].map((r) => r.alias));
  const resolved: ResolvedReference[] = [];
  for (const ref of requested) {
    const existing = kept.get(ref.collectionId);
    if (existing) {
      resolved.push(existing);
      continue;
    }
    const alias = deriveAlias(titles.get(ref.collectionId) ?? '', taken);
    taken.add(alias);
    resolved.push({
      collectionId: ref.collectionId,
      edition: ref.edition,
      alias,
    });
  }
  return resolved;
}

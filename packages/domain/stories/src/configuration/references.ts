import {
  adoptCurrentEdition,
  requireAdoptableEdition,
  type Actor,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { deriveAlias } from './alias.js';

/** A reference as requested: an exact edition, or `current` for the one current at admission. */
export interface RequestedReference {
  readonly collectionId: string;
  readonly edition: number | 'current';
}

export interface ResolvedReference {
  readonly collectionId: string;
  readonly edition: number;
  readonly alias: string;
}

/** Admits each reference in the given (sorted) order, or names the first one not adoptable. */
async function admitFresh(
  tx: Tx,
  actor: Actor,
  fresh: readonly RequestedReference[],
): Promise<
  | Map<string, { edition: number; title: string }>
  | { readonly unavailable: RequestedReference }
> {
  const admitted = new Map<string, { edition: number; title: string }>();
  for (const ref of fresh) {
    const adoption =
      ref.edition === 'current'
        ? await adoptCurrentEdition(tx, actor, ref.collectionId)
        : await requireAdoptableEdition(tx, actor, {
            collectionId: ref.collectionId,
            edition: ref.edition,
          });
    if (adoption.kind !== 'ok') {
      return { unavailable: ref };
    }
    admitted.set(ref.collectionId, {
      edition: adoption.pin.edition,
      title: adoption.title,
    });
  }
  return admitted;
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
  requested: readonly RequestedReference[],
  carried: ReadonlyMap<string, { edition: number; alias: string }>,
): Promise<ResolvedReference[] | { readonly unavailableAt: number }> {
  const kept = new Map<string, ResolvedReference>();
  const fresh: RequestedReference[] = [];
  for (const ref of requested) {
    const previous = carried.get(ref.collectionId);
    if (previous?.edition === ref.edition) {
      kept.set(ref.collectionId, {
        collectionId: ref.collectionId,
        edition: previous.edition,
        alias: previous.alias,
      });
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
  const admitted = await admitFresh(tx, actor, sorted);
  if ('unavailable' in admitted) {
    return { unavailableAt: requested.indexOf(admitted.unavailable) };
  }

  const taken = new Set([...kept.values()].map((r) => r.alias));
  const resolved: ResolvedReference[] = [];
  for (const ref of requested) {
    const existing = kept.get(ref.collectionId);
    if (existing) {
      resolved.push(existing);
      continue;
    }
    const adopted = admitted.get(ref.collectionId);
    if (adopted === undefined) {
      throw new Error('a fresh reference was not admitted');
    }
    const alias = deriveAlias(adopted.title, taken);
    taken.add(alias);
    resolved.push({
      collectionId: ref.collectionId,
      edition: adopted.edition,
      alias,
    });
  }
  return resolved;
}

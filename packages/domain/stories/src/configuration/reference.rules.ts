import { deriveAlias } from './alias.rules.js';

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

/** What admitting a new or changed source answered. */
export interface AdmittedSource {
  readonly edition: number;
  readonly title: string;
}

/**
 * Splits the requested references into those `carried` unchanged (same collection and edition),
 * which keep their edition and alias, and the new or changed ones, in collection-id order.
 */
export function splitReferences(
  requested: readonly RequestedReference[],
  carried: ReadonlyMap<string, { edition: number; alias: string }>,
): {
  readonly kept: ReadonlyMap<string, ResolvedReference>;
  readonly fresh: readonly RequestedReference[];
} {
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
  fresh.sort((a, b) => (a.collectionId < b.collectionId ? -1 : 1));
  return { kept, fresh };
}

/** The references in request order; each admitted one gets a server-derived alias. */
export function assignAliases(
  requested: readonly RequestedReference[],
  kept: ReadonlyMap<string, ResolvedReference>,
  admitted: ReadonlyMap<string, AdmittedSource>,
): ResolvedReference[] {
  const taken = new Set([...kept.values()].map((r) => r.alias));
  return requested.map((ref) => {
    const existing = kept.get(ref.collectionId);
    if (existing) {
      return existing;
    }
    const adopted = admitted.get(ref.collectionId);
    if (adopted === undefined) {
      throw new Error('a fresh reference was not admitted');
    }
    const alias = deriveAlias(adopted.title, taken);
    taken.add(alias);
    return {
      collectionId: ref.collectionId,
      edition: adopted.edition,
      alias,
    };
  });
}

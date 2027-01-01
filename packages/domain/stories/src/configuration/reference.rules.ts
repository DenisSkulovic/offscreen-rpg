import { deriveAlias } from './alias.rules.js';

export interface ResolvedReference {
  readonly collectionId: string;
  readonly edition: number;
  readonly alias: string;
}

/** What admitting a source answered. */
export interface AdmittedSource {
  readonly edition: number;
  readonly title: string;
}

/** The references in request order, each under a server-derived name that is its own. */
export function nameReferences(
  collectionIds: readonly string[],
  admitted: ReadonlyMap<string, AdmittedSource>,
): ResolvedReference[] {
  const taken = new Set<string>();
  return collectionIds.map((collectionId) => {
    const source = admitted.get(collectionId);
    if (source === undefined) {
      throw new Error('a reference was not admitted');
    }
    const alias = deriveAlias(source.title, taken);
    taken.add(alias);
    return { collectionId, edition: source.edition, alias };
  });
}

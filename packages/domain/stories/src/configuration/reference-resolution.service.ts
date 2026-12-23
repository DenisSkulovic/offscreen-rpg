import type {
  Actor,
  createTransactionWriteServices,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import {
  assignAliases,
  splitReferences,
  type AdmittedSource,
  type RequestedReference,
  type ResolvedReference,
} from './reference.rules.js';

type SourceAdoption = Pick<
  ReturnType<typeof createTransactionWriteServices>['adoption'],
  'adoptCurrentEdition' | 'requireAdoptableEdition'
>;

/** Resolves the requested references of a new configuration revision. */
export class ReferenceResolutionService {
  constructor(private readonly sources: SourceAdoption) {}

  /**
   * Unchanged references (same collection and edition as `carried`) keep their edition and
   * alias with no source recheck. New or changed ones are admitted with the adoption service
   * under source-root locks taken in sorted collection-id order. Returns the request position
   * of the first source that is not adoptable instead of references.
   */
  async resolve(
    tx: Tx,
    actor: Actor,
    requested: readonly RequestedReference[],
    carried: ReadonlyMap<string, { edition: number; alias: string }>,
  ): Promise<ResolvedReference[] | { readonly unavailableAt: number }> {
    const { kept, fresh } = splitReferences(requested, carried);
    const admitted = await this.admitSources(tx, actor, fresh);
    if ('unavailable' in admitted) {
      return { unavailableAt: requested.indexOf(admitted.unavailable) };
    }
    return assignAliases(requested, kept, admitted);
  }

  /** Admits each reference in the given (sorted) order, or names the first one not adoptable. */
  private async admitSources(
    tx: Tx,
    actor: Actor,
    fresh: readonly RequestedReference[],
  ): Promise<
    Map<string, AdmittedSource> | { readonly unavailable: RequestedReference }
  > {
    const admitted = new Map<string, AdmittedSource>();
    for (const ref of fresh) {
      const adoption = await this.adopt(tx, actor, ref);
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

  private adopt(
    tx: Tx,
    actor: Actor,
    { collectionId, edition }: RequestedReference,
  ) {
    return edition === 'current'
      ? this.sources.adoptCurrentEdition(tx, actor, collectionId)
      : this.sources.requireAdoptableEdition(tx, actor, {
          collectionId,
          edition,
        });
  }
}

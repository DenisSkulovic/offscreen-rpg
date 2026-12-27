import type { EditionChange } from '@offscreen/document-collections';
import type { PublishedChanges } from './library-reading.types.js';

const notBuilt = (): never => {
  throw new Error('not built');
};

export function chooseVersion<V extends { readonly versionId: string }>(
  _versions: readonly V[],
  _versionId?: string,
): V | undefined {
  return notBuilt();
}

export function isLiveAt(
  _version: { readonly toEdition: number | null },
  _edition: number,
): boolean {
  return notBuilt();
}

export function toPublishedChanges(
  _changes: readonly EditionChange[],
  _size: number,
): PublishedChanges {
  return notBuilt();
}

export const allowRead = (): Promise<void> => notBuilt();

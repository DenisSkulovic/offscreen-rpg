import type { Tx } from '@offscreen/db';
import { listChanges, type Change } from './changes.js';

/** `{path}` selects the live candidate document there; `{removed: basePath}` a removal (R1-1). */
export type Selection =
  { readonly path: string } | { readonly removed: string };

export type CaptureRefusalCode =
  'no-change' | 'scratch-path' | 'duplicate-document' | 'not-removed';

/** A recoverable refusal of the selection; nothing is captured. */
export class CaptureRefusal extends Error {
  constructor(
    readonly code: CaptureRefusalCode,
    readonly entry: Selection,
  ) {
    super(code);
    this.name = 'CaptureRefusal';
  }
}

export interface CapturedChange {
  readonly documentId: string;
  readonly kind: 'added' | 'modified' | 'moved' | 'removed';
  readonly baseVersionId: string | null;
  readonly path: string | null;
  readonly bodySha256: string | null;
  readonly revision: number;
}

const SCRATCH = /^\/?scratch(\/|$)/;
const STORY = /^\/?story\//;

/**
 * Resolves each entry against the change list, never against the live view alone. Pure over
 * `changes`; throws `CaptureRefusal` for a path with no change, a scratch path, the same
 * document selected twice, or `removed` naming a document that is not removed.
 */
export function selectChanges(
  changes: readonly Change[],
  selection: readonly Selection[],
): CapturedChange[] {
  const taken = new Set<string>();
  return selection.map((entry) => {
    let found: Change | undefined;
    if ('removed' in entry) {
      found = changes.find(
        (c) => c.kind === 'removed' && c.basePath === entry.removed,
      );
      if (found === undefined) {
        throw new CaptureRefusal('not-removed', entry);
      }
    } else {
      if (SCRATCH.test(entry.path)) {
        throw new CaptureRefusal('scratch-path', entry);
      }
      const logical = entry.path.replace(STORY, '').replace(/^\/+/, '');
      if (
        changes.some(
          (c) =>
            c.kind === 'scratch' &&
            c.path === logical &&
            !changes.some((o) => o.kind !== 'scratch' && o.path === logical),
        )
      ) {
        throw new CaptureRefusal('scratch-path', entry);
      }
      found = changes.find(
        (c) =>
          c.kind !== 'scratch' && c.kind !== 'removed' && c.path === logical,
      );
      if (found === undefined) {
        throw new CaptureRefusal('no-change', entry);
      }
    }
    if (taken.has(found.documentId)) {
      throw new CaptureRefusal('duplicate-document', entry);
    }
    taken.add(found.documentId);
    if (found.kind === 'scratch') {
      throw new CaptureRefusal('scratch-path', entry);
    }
    return {
      documentId: found.documentId,
      kind: found.kind,
      baseVersionId: found.baseVersionId,
      path: found.path,
      bodySha256: found.bodySha256,
      revision: found.revision,
    };
  });
}

/** `captureSelected(tx, setId, selection)` (R1-1): the exact changes the publication will insert. */
export async function captureSelected(
  tx: Tx,
  setId: string,
  selection: readonly Selection[],
): Promise<CapturedChange[]> {
  return selectChanges(await listChanges(tx, setId), selection);
}

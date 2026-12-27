import type { LiveDocument } from '../reading/library-reading.types.js';
import type { LibraryChanges } from './library-change.types.js';

export function toEditionChanges(
  _changes: LibraryChanges,
  _live: ReadonlyMap<string, LiveDocument>,
): unknown[] {
  throw new Error('not built');
}

import type { ManagerContext } from '@offscreen/document-collections';
import type { LiveDocument } from '../reading/library-reading.types.js';
import type {
  ChangeProblem,
  EditionProblem,
  LibraryChanges,
  ProposedCommit,
} from './library-change.types.js';

type Library = ReadonlyMap<string, LiveDocument>;

export function findChangeProblems(
  _changes: LibraryChanges & { readonly expected: readonly string[] },
  _live: Library,
): ChangeProblem[] {
  throw new Error('not built');
}

export function findEditionProblems(
  _manager: ManagerContext,
  _at: {
    readonly collectionId: string;
    readonly operationId: string;
    readonly baseEdition: number;
  },
  _changes: LibraryChanges,
  _live: Library,
): EditionProblem[] {
  throw new Error('not built');
}

export function judgeChanges(
  _manager: ManagerContext,
  _at: {
    readonly collectionId: string;
    readonly operationId: string;
    readonly baseEdition: number;
  },
  _proposed: Pick<ProposedCommit, 'changes' | 'expected'>,
  _live: Library,
): {
  readonly problems: ChangeProblem[];
  readonly editionProblems: EditionProblem[];
} {
  throw new Error('not built');
}

import type {
  DocumentCollectionServices,
  EditionRef,
  ManagerContext,
  pathViolation,
  ChangeIssue,
  ChangeRefusalReason,
} from '@offscreen/document-collections';
import type { LiveDocument } from '../reading/library-reading.types.js';

/** What Document Collections is asked to save a change of a Library. */
export type LibraryManaged = Pick<
  DocumentCollectionServices['managed'],
  'readCurrentEdition' | 'commitEdition'
>;

/** A Library, and the manager its changes are made as, whom Document Collections checks. */
export interface ManagedLibrary {
  readonly libraryId: string;
  readonly manager: ManagerContext;
}

/**
 * What somebody asks of a Library: documents to publish, by path and text, and paths to remove.
 * Earlier and removed paths name documents as they were before the changes.
 */
export interface LibraryChanges {
  readonly publish: readonly {
    readonly path: string;
    /** The path the document had before: a move, which keeps the document. */
    readonly from?: string | undefined;
    /** A move without one keeps its text. Without either, no edition is made of the changes. */
    readonly text: string | undefined;
  }[];
  readonly remove: readonly string[];
  /**
   * The published documents are then all that the Library holds; every other one is removed. No
   * earlier path and no path to remove is given.
   */
  readonly replaceAll?: boolean | undefined;
}

/** Changes, and the operation that would save them. */
export interface LibraryCommit {
  readonly operationId: string;
  readonly changes: LibraryChanges;
}

/** A commit to check, and the paths its caller expects the Library to hold afterwards. */
export interface ProposedCommit extends LibraryCommit {
  readonly expected: readonly string[];
}

/**
 * One thing wrong with changes as they are named, by the caller's list and index; `expected` is
 * the list of paths the caller expects the Library to hold afterwards.
 */
export type ChangeProblem =
  | {
      readonly code: 'invalid_path';
      readonly field: 'publish' | 'from' | 'remove' | 'expected';
      readonly index: number;
      readonly path: string;
      readonly violation: NonNullable<ReturnType<typeof pathViolation>>;
    }
  | {
      readonly code:
        | 'published_twice'
        | 'removed_twice'
        | 'also_published'
        | 'also_moved'
        | 'moved_twice'
        | 'nothing_to_move'
        | 'occupied'
        | 'nothing_to_remove'
        | 'expected_absent';
      readonly index: number;
      readonly path: string;
    }
  | {
      readonly code: 'folder_collision';
      readonly path: string;
      readonly other: string;
    }
  | {
      readonly code: 'copy';
      readonly index: number;
      readonly path: string;
      /** The document that holds the same text and stays. */
      readonly holder: string;
    };

/** Why changes cannot replace all documents. */
export type ReplacementProblem =
  | {
      /** An entry's earlier path, or a path to remove. */
      readonly code: 'earlier_path' | 'removal_given';
      readonly index: number;
      readonly path: string;
    }
  | { readonly code: 'nothing_published' };

/** One refusal of Document Collections' own rules on the edition the changes make. */
export type EditionProblem =
  | {
      readonly code: 'refused_change';
      /** The index of the published entry. */
      readonly index: number;
      readonly part: 'title' | 'body' | 'path';
      readonly reason: ChangeRefusalReason;
    }
  /** A refusal that is of no entry's title, text or path: a limit of the batch among them. */
  | ({ readonly code: 'refused_edition' } & ChangeIssue);

/** What a check finds: the current edition, its documents and what is wrong with the changes. */
export interface LibraryCheck {
  readonly ref: EditionRef;
  readonly live: ReadonlyMap<string, LiveDocument>;
  readonly problems: readonly ChangeProblem[];
  readonly editionProblems: readonly EditionProblem[];
  /** Only of a replacement. */
  readonly replacementProblems?: readonly ReplacementProblem[];
}

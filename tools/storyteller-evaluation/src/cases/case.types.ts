import type { EvaluationCase } from './case.schema.js';

/** What stands at a path below a folder; a symbolic link is `other`. */
export interface FolderEntry {
  readonly path: string;
  readonly kind: 'file' | 'folder' | 'other';
}

/** The folder of the cases, from `content`. */
export const CASES_FOLDER = 'storyteller-evaluation/cases';
export const CONTENT_FILE = 'case.json';
export const ANSWER_FILE = 'answers/meets.json';
export const INSTRUCTIONS_FILE = 'instructions.md';
/** The folder of the starting Library. */
export const LIBRARY = 'library/';

/** The folder of the recorded answers, a file for each trial. */
export const RECORDINGS = 'recordings/';

/** The recorded answers of one trial, in the order given. */
interface Recording {
  /** Counted from 1. */
  readonly trial: number;
  /** Each in the form of Models, which a replay checks again. */
  readonly answers: readonly unknown[];
}

/** One reply of the scripted model: the tools that it asks for at once. */
export type CaseReply = EvaluationCase['history'][number]['replies'][number];

/** A whole case, with everything that playing it needs. */
export interface PlayableCase {
  readonly name: string;
  readonly content: EvaluationCase;
  /** The replies of each measured step. */
  readonly answer: readonly (readonly CaseReply[])[];
  /** The starting Library. */
  readonly documents: readonly {
    readonly path: string;
    readonly text: string;
  }[];
  /** The storyteller prompt of this story, where the case has its own. */
  readonly instructions?: string;
  /** In the order of the trials. */
  readonly recordings: readonly Recording[];
}

/** A case of the folder: whole, or with everything that is wrong with it. */
export type CheckedCase =
  | { readonly kind: 'whole'; readonly case: PlayableCase }
  | {
      readonly kind: 'refused';
      readonly name: string;
      readonly refusals: readonly string[];
    };

/** One fact of a case that is judged. */
export type Expectation = EvaluationCase['expect'][number];

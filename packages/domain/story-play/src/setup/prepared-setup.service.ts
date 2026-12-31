// SP-447: whether a setup that somebody wrote ahead of a story could become its setup, by the rules
// that a written setup is held to.
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import type { LibraryChangeService } from '@offscreen/library';
import { checkSetup } from '../schemas/proposal.rules.js';
import { STEP_LIMITS } from '../steps/admission/step-admission.rules.js';
import {
  toChangeWords,
  toEditionWords,
} from '../writing/publication/library-problem.rules.js';
import { nextStepProblems } from '../writing/publication/next-input.rules.js';

interface PreparedSetup {
  /** The Story Prompt that the setup was written for. */
  readonly prompt: string;
  readonly documents: readonly {
    readonly path: string;
    readonly text: string;
  }[];
  readonly atHand: readonly string[];
}

/** The most references a story can have, each with the longest alias Stories gives. */
const MOST_REFERENCES = Array.from(
  { length: STORY_LIMITS.maxReferences },
  () => ({ alias: 'x'.repeat(48) }),
);

export class PreparedSetupService {
  constructor(
    private readonly changes: Pick<LibraryChangeService, 'checkReplacement'>,
  ) {}

  /** Every problem of the setup, in words; none when a story could begin with it. */
  findProblems(setup: PreparedSetup): string[] {
    return [
      ...this.findFormProblems(setup),
      ...this.findAbsentAtHand(setup),
      ...this.findLibraryProblems(setup),
      ...this.findFitProblems(setup),
    ];
  }

  /** SP-380 and the documents at hand of SP-193, by the form of a written setup. */
  private findFormProblems({ documents, atHand }: PreparedSetup): string[] {
    const checked = checkSetup({
      // A written setup names a workspace file for each document; only its paths count here.
      publish: documents.map(({ path }) => ({ file: 'document', path })),
      atHand,
    });
    return checked.ok ? [] : [...checked.problems];
  }

  private findAbsentAtHand({ documents, atHand }: PreparedSetup): string[] {
    const held = new Set(documents.map((document) => document.path));
    return atHand.flatMap((path, index) =>
      held.has(path)
        ? []
        : [`atHand.${String(index)}: there is no document at ${path}`],
    );
  }

  private findLibraryProblems({ documents }: PreparedSetup): string[] {
    const { problems, editionProblems } =
      this.changes.checkReplacement(documents);
    const publish = documents.map(({ path }) => ({ file: path, path }));
    return [
      ...problems.map((problem) => toChangeWords(problem, publish)),
      ...editionProblems.map(toEditionWords),
    ];
  }

  /** SP-362, assuming the most references that a story can have. */
  private findFitProblems({
    prompt,
    documents,
    atHand,
  }: PreparedSetup): string[] {
    return nextStepProblems(
      {
        capture: { direction: prompt, references: MOST_REFERENCES },
        policy: STEP_LIMITS,
        atHand: documents.filter(({ path }) => atHand.includes(path)),
      },
      [],
      undefined,
    );
  }
}

// SP-447: whether a setup that somebody wrote ahead of a story could become its setup, by the rules
// that a written setup is held to.
import type { Tx } from '@offscreen/db';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import type { LibraryChangeService } from '@offscreen/library';
import { checkSetup } from '../schemas/proposal.rules.js';
import { STEP_LIMITS } from '../steps/admission/step-admission.rules.js';
import {
  toChangeWords,
  toEditionWords,
} from '../writing/publication/library-problem.rules.js';
import {
  nextStepProblems,
  type NextPolicy,
} from '../writing/publication/next-input.rules.js';
import type { PublishedPassageService } from '../writing/publication/published-passage.service.js';
import type { PreparedStarter, Starters } from '../story/starter.types.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import { Refused } from '../story/story-play.errors.js';
import type { Actor } from '../story/story-play.types.js';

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

/** A starter's setup, for the story that a start has just made. */
export interface SetupPublication {
  readonly storyId: string;
  readonly stepId: string;
  readonly starter: PreparedStarter;
  /** The story's current Story Prompt. */
  readonly prompt: string;
  /** What the first passage would be given, and within what limits (SP-450). */
  readonly capture: Parameters<typeof nextStepProblems>[0]['capture'];
  readonly policy: NextPolicy;
}

export class PreparedSetupService {
  constructor(
    private readonly changes: Pick<
      LibraryChangeService,
      'checkReplacement' | 'commit'
    >,
    /** Both there where setups are published; the check of a prepared one needs neither. */
    private readonly access?: Pick<StoryAccessService, 'readStoryLibrary'>,
    private readonly passages?: Pick<PublishedPassageService, 'saveSetup'>,
    private readonly starters?: Starters,
  ) {}

  /** The starter under the key that a story can begin from; none without a setup (SP-443). */
  find(key: string): PreparedStarter | undefined {
    const starter = this.starters?.getTemplate(key);
    return starter?.setup && { text: starter.text, setup: starter.setup };
  }

  /** Publishes the starter's documents as the current setup of the story, with no attempt (SP-444). */
  async publish(tx: Tx, actor: Actor, setup: SetupPublication): Promise<void> {
    const { access, passages } = this;
    if (access === undefined || passages === undefined) {
      throw new Error('this composition publishes no setups');
    }
    const { storyId, stepId, starter } = setup;
    this.requireFirstPassageFits(setup);
    const library = await access.readStoryLibrary(tx, storyId, actor.userId);
    const libraryEdition = await this.changes.commit(tx, library, {
      operationId: stepId,
      changes: { replaceWith: [...starter.setup.documents] },
    });
    await passages.saveSetup(
      tx,
      { storyId, setupNumber: 1 },
      { atHand: [...starter.setup.atHand], libraryEdition },
    );
  }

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

  /** SP-450: with another prompt than the starter's, keeping the setup is checked instead (SP-381). */
  private requireFirstPassageFits({
    starter,
    prompt,
    capture,
    policy,
  }: SetupPublication): void {
    if (prompt !== starter.text) {
      return;
    }
    const { documents, atHand } = starter.setup;
    const problems = nextStepProblems(
      {
        capture,
        policy,
        atHand: documents.filter(({ path }) => atHand.includes(path)),
      },
      [],
      undefined,
    );
    if (problems.length > 0) {
      throw new Refused({ refused: 'setup_too_large' });
    }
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

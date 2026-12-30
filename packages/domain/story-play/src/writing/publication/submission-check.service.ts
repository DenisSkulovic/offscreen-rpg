import type { EditionRef } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { IllustrationOfferService } from '@offscreen/illustrations';
import type {
  LibraryChangeService,
  LibraryReadingService,
} from '@offscreen/library';
import { checkProposal, checkSetup } from '../../schemas/proposal.rules.js';
import type { Submission } from '../../schemas/proposal.schema.js';
import { paragraphsOf } from '../../schemas/paragraphs.rules.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { readText } from '../../story/stored-text.rules.js';
import { StoryErased } from '../../story/story-play.errors.js';
import type { StepKind } from '../../story/story-play.types.js';
import { normalize } from '../turn/workspace/workspace.rules.js';
import type { WorkspaceService } from '../turn/workspace/workspace.service.js';
import type { CurrentFile } from '../turn/workspace/workspace.types.js';
import { nextStepProblems, type NextPolicy } from './next-input.rules.js';
import {
  editionProblems,
  everyProblem,
  omitMissingFiles,
  unstorableText,
} from './proposal-problem.rules.js';
import { toLibraryChanges } from './proposal-change.mapper.js';
import { picturesOf, tidyLook, tidyProposal } from './proposal-tidy.rules.js';
import { passageProblems } from './publication.rules.js';

/** The attempt whose submission is checked. */
export interface SubmittingAttempt {
  readonly attemptId: string;
  readonly storyId: string;
  readonly stepId: string;
  readonly actorId: string;
  readonly kind: StepKind;
  /** Whether `submit` told of the field `pictures`, which `submit` alone decides (SP-415). */
  readonly toldOfPictures: boolean;
}

export type CheckedSubmission =
  | {
      readonly ok: true;
      readonly proposal: Submission;
      /** Of a passage: the values of its look that were not taken as given (SP-398). */
      readonly replaced?: number;
    }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * The passage's text, empty for a setup, which has none, and each published file's, by the name the
 * proposal gives the file.
 */
export interface ProposalTexts {
  readonly passage: string;
  readonly files: ReadonlyMap<string, string>;
}

/** A proposal and the Library it is judged against. */
interface Judged {
  readonly attempt: SubmittingAttempt;
  readonly nextPolicy: NextPolicy;
  readonly proposal: Submission;
  readonly texts: ProposalTexts;
}

/** Whether a submission could publish (SP-61, SP-62, SP-192, SP-193, SP-231). */
export class SubmissionCheckService {
  constructor(
    private readonly texts: Pick<
      TextStoreService,
      'readTexts' | 'isScopeErased'
    >,
    private readonly workspace: Pick<WorkspaceService, 'listLive'>,
    private readonly library: Pick<LibraryReadingService, 'readText'>,
    private readonly changes: Pick<LibraryChangeService, 'check'>,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'readConfiguration' | 'readStoryLibrary'
    >,
    private readonly offers: Pick<IllustrationOfferService, 'read'>,
  ) {}

  /**
   * Every problem of a submission: its form, the workspace and the Library's state (SP-62). A
   * passage's look and words are tidied first (SP-394, SP-400), so what is given back to seal is
   * what was checked.
   */
  async check(
    attempt: SubmittingAttempt,
    nextPolicy: NextPolicy,
    input: unknown,
  ): Promise<CheckedSubmission> {
    const look = attempt.kind === 'setup' ? undefined : tidyLook(input);
    const checked =
      look === undefined
        ? checkSetup(input)
        : checkProposal(tidyProposal(look.input));
    const proposal = checked.ok ? checked.proposal : checked.draft;
    const found =
      proposal === undefined
        ? { problems: [], passage: '' }
        : await this.findProblems(attempt, nextPolicy, proposal);
    const problems = everyProblem(
      checked.ok ? [] : checked.problems,
      found.problems,
    );
    return !checked.ok || problems.length > 0
      ? { ok: false, problems }
      : {
          ok: true,
          proposal: attempt.toldOfPictures
            ? this.addOffers(checked.proposal, input, found.passage)
            : checked.proposal,
          ...(look !== undefined && { replaced: look.replaced }),
        };
  }

  /** SP-442: the usable offers of a passage that could offer them go into what is sealed. */
  private addOffers(
    proposal: Submission,
    input: unknown,
    passage: string,
  ): Submission {
    if (!('passage' in proposal)) {
      return proposal;
    }
    const pictures = this.offers.read(
      picturesOf(input),
      paragraphsOf(passage).length,
    );
    return pictures.length === 0 ? proposal : { ...proposal, pictures };
  }

  /** The words of the files the proposal names and of its passage; each must be there to read. */
  async readProposalTexts(
    step: { readonly id: string; readonly storyId: string },
    proposal: Submission,
  ): Promise<ProposalTexts> {
    const listed = await this.workspace.listLive(step.id);
    return await this.readListedTexts(step.storyId, listed, proposal);
  }

  private async readListedTexts(
    storyId: string,
    listed: readonly CurrentFile[],
    proposal: Submission,
  ): Promise<ProposalTexts> {
    const held = new Map(listed.map((f) => [f.path, f]));
    const read = (path: string) =>
      this.readFile(storyId, held.get(normalize(path)));
    const files = new Map<string, string>();
    for (const { file } of proposal.publish) {
      if (file !== undefined) {
        files.set(file, await read(file));
      }
    }
    if (!('passage' in proposal)) {
      return { passage: '', files };
    }
    const passage =
      'file' in proposal.passage
        ? await read(proposal.passage.file)
        : proposal.passage.text;
    return { passage, files };
  }

  private async readFile(
    storyId: string,
    file: CurrentFile | undefined,
  ): Promise<string> {
    const [stored] =
      file === undefined
        ? []
        : await this.access.inTransaction((tx) =>
            this.texts.readTexts(tx, storyId, [file.textId]),
          );
    const text = readText(stored);
    if (text === undefined) {
      return await this.refuseUnreadable(storyId, stored?.state);
    }
    return text;
  }

  /**
   * SP-204: an erasure may run between the listing and the read, and then gives the files other
   * paths. No message names the file: it would carry the story's words into the failure history.
   */
  private async refuseUnreadable(
    storyId: string,
    state: string | undefined,
  ): Promise<never> {
    const erased =
      state === 'erased' ||
      (await this.access.inTransaction((tx) =>
        this.texts.isScopeErased(tx, storyId),
      ));
    if (erased) {
      throw new StoryErased(storyId);
    }
    throw new Error('a file of the sealed proposal is not readable');
  }

  private async findProblems(
    attempt: SubmittingAttempt,
    nextPolicy: NextPolicy,
    proposal: Submission,
  ): Promise<{ readonly problems: string[]; readonly passage: string }> {
    const unstorable = unstorableText(proposal);
    if (unstorable.length > 0) {
      return { problems: unstorable, passage: '' };
    }
    const listed = await this.workspace.listLive(attempt.stepId);
    const { readable, missing } = omitMissingFiles(
      proposal,
      listed.map((f) => f.path),
    );
    const texts = await this.readListedTexts(attempt.storyId, listed, readable);
    const problems = [
      ...missing,
      ...('passage' in proposal ? passageProblems(texts.passage) : []),
      ...(await this.findLibraryProblems({
        attempt,
        nextPolicy,
        proposal,
        texts,
      })),
    ];
    return { problems, passage: texts.passage };
  }

  /** Document Collections' own rules over the Library as it stands, found before the seal. */
  private async findLibraryProblems({
    attempt,
    nextPolicy,
    proposal,
    texts,
  }: Judged): Promise<string[]> {
    return await this.access.inTransaction(async (tx) => {
      const { storyId, actorId, attemptId } = attempt;
      const check = await this.changes.check(
        tx,
        await this.access.readStoryLibrary(tx, storyId, actorId),
        {
          operationId: attemptId,
          changes: toLibraryChanges(proposal, texts.files),
          expected: proposal.atHand,
        },
      );
      const found = editionProblems(check, proposal, texts);
      // SP-433: no step follows a passage that ends its story. One with options may still go on.
      if ('passage' in proposal && proposal.ends && !proposal.options.length) {
        return found;
      }
      const next = await this.findNextInputProblems(tx, check.ref, {
        storyId,
        nextPolicy,
        proposal,
        texts,
      });
      return [...found, ...next];
    });
  }

  /** SP-231: whether the next step could carry this passage with these documents at hand. */
  private async findNextInputProblems(
    tx: Tx,
    ref: EditionRef,
    {
      storyId,
      nextPolicy,
      proposal,
      texts,
    }: Omit<Judged, 'attempt'> & { readonly storyId: string },
  ): Promise<string[]> {
    const capture = await this.access.readConfiguration(tx, storyId);
    const atHand = [];
    for (const path of new Set(proposal.atHand)) {
      atHand.push({
        path,
        text: await this.readTextAfter(tx, ref, { proposal, texts, path }),
      });
    }
    return nextStepProblems(
      { capture, policy: nextPolicy, atHand },
      'passage' in proposal ? proposal.options : [],
      'passage' in proposal ? texts.passage : undefined,
    );
  }

  /** The text a document at hand would have after this publication. */
  private async readTextAfter(
    tx: Tx,
    ref: EditionRef,
    {
      proposal,
      texts,
      path,
    }: Pick<Judged, 'proposal' | 'texts'> & { readonly path: string },
  ): Promise<string> {
    const published = proposal.publish.find((p) => p.path === path);
    if (published?.file !== undefined) {
      return texts.files.get(published.file) ?? '';
    }
    // A setup keeps nothing of the Library it replaces (SP-362).
    if (!('passage' in proposal)) {
      return '';
    }
    // A move without a file keeps the text it has at its earlier path.
    const now = published?.from ?? path;
    return (await this.library.readText(tx, ref, now)) ?? '';
  }
}

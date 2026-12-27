import type {
  DocumentCollectionServices,
  EditionRef,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { toManager } from '../../library/library-change.mapper.js';
import type { DocumentClassRepository } from '../../library/document-class.repository.js';
import type { LibraryService } from '../../library/library.service.js';
import type { LiveDocument } from '../../library/library.types.js';
import { checkProposal } from '../../schemas/proposal.rules.js';
import type { Proposal } from '../../schemas/proposal.schema.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { readText } from '../../story/stored-text.rules.js';
import { StoryErased } from '../../story/story-play.errors.js';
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
import { passageProblems, spoilerProblems } from './publication.rules.js';

/** The attempt whose submission is checked. */
export interface SubmittingAttempt {
  readonly attemptId: string;
  readonly storyId: string;
  readonly stepId: string;
  readonly actorId: string;
}

export type CheckedSubmission =
  | { readonly ok: true; readonly proposal: Proposal }
  | { readonly ok: false; readonly problems: readonly string[] };

/** The passage's text and each published file's, by the name the proposal gives the file. */
export interface ProposalTexts {
  readonly passage: string;
  readonly files: ReadonlyMap<string, string>;
}

export interface CurrentLibrary {
  readonly ref: EditionRef;
  readonly live: ReadonlyMap<string, LiveDocument>;
}

/** A proposal and the Library it is judged against. */
interface Judged {
  readonly attempt: SubmittingAttempt;
  readonly nextPolicy: NextPolicy;
  readonly proposal: Proposal;
  readonly texts: ProposalTexts;
}

/** Whether a submission could publish (SP-61, SP-62, SP-192, SP-193, SP-231). */
export class SubmissionCheckService {
  constructor(
    private readonly classes: Pick<DocumentClassRepository, 'countSpoilers'>,
    private readonly texts: Pick<TextStoreService, 'readTexts'>,
    private readonly workspace: Pick<WorkspaceService, 'listLive'>,
    private readonly library: Pick<LibraryService, 'listLive' | 'readText'>,
    private readonly managed: Pick<
      DocumentCollectionServices['managed'],
      'readCurrentEdition'
    >,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'readConfiguration' | 'readLibraryId'
    >,
  ) {}

  /** Every problem of a submission: its form, the workspace and the Library's state (SP-62). */
  async check(
    attempt: SubmittingAttempt,
    nextPolicy: NextPolicy,
    input: unknown,
  ): Promise<CheckedSubmission> {
    const checked = checkProposal(input);
    const proposal = checked.ok ? checked.proposal : checked.draft;
    const found =
      proposal === undefined
        ? []
        : await this.findProblems(attempt, nextPolicy, proposal);
    const problems = everyProblem(checked.ok ? [] : checked.problems, found);
    return !checked.ok || problems.length > 0
      ? { ok: false, problems }
      : { ok: true, proposal: checked.proposal };
  }

  /** The words of the files the proposal names and of its passage; each must be there to read. */
  async readProposalTexts(
    step: { readonly id: string; readonly storyId: string },
    proposal: Proposal,
  ): Promise<ProposalTexts> {
    const listed = await this.workspace.listLive(step.id);
    return await this.readListedTexts(step.storyId, listed, proposal);
  }

  private async readListedTexts(
    storyId: string,
    listed: readonly CurrentFile[],
    proposal: Proposal,
  ): Promise<ProposalTexts> {
    const held = new Map(listed.map((f) => [f.path, f]));
    const read = (path: string) =>
      this.readFile(storyId, path, held.get(normalize(path)));
    const files = new Map<string, string>();
    for (const p of proposal.publish) {
      files.set(p.file, await read(p.file));
    }
    const passage =
      'file' in proposal.passage
        ? await read(proposal.passage.file)
        : proposal.passage.text;
    return { passage, files };
  }

  /** The story's Library as it stands: its edition and the documents it holds. */
  async readLibrary(
    tx: Tx,
    storyId: string,
    actorId: string,
  ): Promise<CurrentLibrary> {
    const libraryId = await this.access.readLibraryId(tx, storyId);
    if (libraryId === undefined) {
      throw new Error('story not found');
    }
    const current = await this.managed.readCurrentEdition(
      tx,
      toManager(storyId, actorId),
      libraryId,
    );
    if (current.kind !== 'ok') {
      throw new Error('the story Library edition is missing');
    }
    const ref = { collectionId: libraryId, edition: current.edition };
    return { ref, live: await this.library.listLive(tx, ref) };
  }

  private async readFile(
    storyId: string,
    path: string,
    file: CurrentFile | undefined,
  ): Promise<string> {
    const [stored] =
      file === undefined
        ? []
        : await this.access.inTransaction((tx) =>
            this.texts.readTexts(tx, storyId, [file.textId]),
          );
    if (stored?.state === 'erased') {
      throw new StoryErased(storyId);
    }
    const text = readText(stored);
    if (text === undefined) {
      throw new Error(`sealed proposal file ${path} is not readable`);
    }
    return text;
  }

  private async findProblems(
    attempt: SubmittingAttempt,
    nextPolicy: NextPolicy,
    proposal: Proposal,
  ): Promise<string[]> {
    const unstorable = unstorableText(proposal);
    if (unstorable.length > 0) {
      return unstorable;
    }
    const listed = await this.workspace.listLive(attempt.stepId);
    const { readable, missing } = omitMissingFiles(
      proposal,
      listed.map((f) => f.path),
    );
    const texts = await this.readListedTexts(attempt.storyId, listed, readable);
    return [
      ...missing,
      ...passageProblems(texts.passage),
      ...(await this.findLibraryProblems({
        attempt,
        nextPolicy,
        proposal,
        texts,
      })),
    ];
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
      const { ref, live } = await this.readLibrary(tx, storyId, actorId);
      const found = editionProblems(
        {
          storyId,
          actorId,
          attemptId,
          library: ref.collectionId,
          edition: ref.edition,
          live,
        },
        proposal,
        texts,
      );
      const next = await this.findNextInputProblems(tx, ref, {
        storyId,
        nextPolicy,
        proposal,
        texts,
      });
      // Only changes the Library would take are counted against its spoiler bound.
      const past =
        found.length === 0
          ? spoilerProblems(
              await this.classes.countSpoilers(tx, ref.collectionId),
              proposal.publish,
              live,
            )
          : [];
      return [...found, ...past, ...next];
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
      proposal.options,
      texts.passage,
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
    if (published !== undefined) {
      return texts.files.get(published.file) ?? '';
    }
    return (await this.library.readText(tx, ref, path)) ?? '';
  }
}

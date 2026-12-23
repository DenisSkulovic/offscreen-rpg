import {
  prepareManagedEdition,
  type DocumentCollectionServices,
  type EditionRef,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { PublicationCancelled } from '../../attempts/attempt.errors.js';
import type { StepRow } from '../../attempts/attempt.repository.js';
import type { AttemptService } from '../../attempts/attempt.service.js';
import type { PublishOutcome } from '../../attempts/attempt.types.js';
import type { LibraryService } from '../../library/library.service.js';
import type { LiveDocument } from '../../library/library.types.js';
import { checkProposal } from '../../schemas/proposal.rules.js';
import { PASSAGE_UNITS, type Proposal } from '../../schemas/proposal.schema.js';
import type { CallTally } from '../../story/attempt-end.types.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { readText, storedTextId } from '../../story/stored-text.rules.js';
import { StoryErased } from '../../story/story-play.errors.js';
import { captureSchema } from '../../story/stored.schema.js';
import { toLibraryChanges, toManager } from './library-change.mapper.js';
import { nextStepProblems, type NextPolicy } from './next-input.rules.js';
import {
  editionProblems,
  everyProblem,
  heldFiles,
  unstorableText,
} from './proposal-problem.rules.js';
import type { PublicationRepository } from './publication.repository.js';
import {
  passageProblems,
  pastSpoilerLimit,
  spoilerProblems,
} from './publication.rules.js';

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

/** A published passage and its words. */
export interface PublishedPassage {
  readonly number: number;
  readonly title: string;
  readonly text: string;
}

/** The passage's text and each published file's, by the name the proposal gives the file. */
interface ProposalTexts {
  readonly passage: string;
  readonly files: ReadonlyMap<string, string>;
}

/** The sealed texts, the passage already encoded so that no codec work runs under a lock. */
type SealedTexts = Awaited<ReturnType<PublicationService['encodeSealed']>>;

/** A proposal and the Library it is judged against. */
interface Judged {
  readonly attempt: SubmittingAttempt;
  readonly nextPolicy: NextPolicy;
  readonly proposal: Proposal;
  readonly texts: ProposalTexts;
}

/** What may be published, and the publication of it (SP-61 to SP-63, SP-80 to SP-85). */
export class PublicationService {
  constructor(
    private readonly attempts: Pick<AttemptService, 'publishSealed'>,
    private readonly records: Pick<
      PublicationRepository,
      keyof PublicationRepository
    >,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putTexts' | 'readTexts' | 'isScopeErased'
    >,
    private readonly library: Pick<LibraryService, 'listLive' | 'readText'>,
    private readonly managed: Pick<
      DocumentCollectionServices['managed'],
      'getEdition' | 'commitEdition'
    >,
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'readConfiguration'
    >,
  ) {}

  /**
   * Publishes what a sealed attempt submitted, once. The texts are read and encoded first, so
   * that this work holds no lock. `tally` counts the tool calls of the run that ends here.
   */
  async publish(
    attemptId: string,
    execution: string,
    tally?: Readonly<CallTally>,
  ): Promise<PublishOutcome> {
    let texts: SealedTexts | undefined;
    try {
      texts = await this.readSealedTexts(attemptId);
    } catch (error) {
      if (
        error instanceof PublicationCancelled ||
        error instanceof StoryErased
      ) {
        return { state: 'cancelled' };
      }
      throw error;
    }
    return await this.attempts.publishSealed(
      attemptId,
      execution,
      (tx, row, requireDeliverable) =>
        this.deliver(tx, row, { texts, requireDeliverable }),
      tally,
    );
  }

  /**
   * Every problem of a submission: its form, the workspace and the Library's state (SP-62).
   * `paths` lists the workspace's files, and is not asked for a proposal that cannot be stored.
   */
  async check(
    attempt: SubmittingAttempt,
    nextPolicy: NextPolicy,
    paths: () => Promise<readonly string[]>,
    input: unknown,
  ): Promise<CheckedSubmission> {
    const checked = checkProposal(input);
    const proposal = checked.ok ? checked.proposal : checked.draft;
    const found =
      proposal === undefined
        ? []
        : await this.findProblems(attempt, nextPolicy, { proposal, paths });
    const problems = everyProblem(checked.ok ? [] : checked.problems, found);
    return !checked.ok || problems.length > 0
      ? { ok: false, problems }
      : { ok: true, proposal: checked.proposal };
  }

  /** A published passage of the story, when it is there to read. */
  async readPublished(
    storyId: string,
    number: number,
  ): Promise<PublishedPassage | undefined> {
    return await this.access.inTransaction(async (tx) => {
      const row = await this.records.findPassage(tx, storyId, number);
      if (row === undefined) {
        return undefined;
      }
      const [stored] = await this.texts.readTexts(tx, storyId, [row.textId]);
      const text = readText(stored);
      return text === undefined
        ? undefined
        : { number: row.number, title: row.title, text };
    });
  }

  /** None for an attempt that is not sealed; the locked row is checked again in the transaction. */
  private async readSealedTexts(attemptId: string) {
    const row = await this.records.findSealed(attemptId);
    if (row?.attempt.state !== 'sealed') {
      return undefined;
    }
    const checked = checkProposal(row.attempt.proposal);
    return checked.ok
      ? await this.encodeSealed(row.step, checked.proposal)
      : undefined;
  }

  private async encodeSealed(step: StepRow['step'], proposal: Proposal) {
    const { passage, files } = await this.readTexts(step, proposal);
    if (passage.length > PASSAGE_UNITS) {
      // SP-194 also binds a passage given as a workspace file; nothing is stored.
      throw new Error('the sealed passage exceeds the passage length limit');
    }
    return { passage: await this.texts.prepareText(passage), files };
  }

  private async readTexts(
    step: { readonly id: string; readonly storyId: string },
    proposal: Proposal,
  ): Promise<ProposalTexts> {
    const files = new Map<string, string>();
    for (const p of proposal.publish) {
      files.set(p.file, await this.readFile(step, p.file));
    }
    const passage =
      'file' in proposal.passage
        ? await this.readFile(step, proposal.passage.file)
        : proposal.passage.text;
    return { passage, files };
  }

  /** The words a path of the step's workspace holds; they must be there to read. */
  private async readFile(
    step: { readonly id: string; readonly storyId: string },
    path: string,
  ): Promise<string> {
    const textId = await this.records.findFileTextId(step.id, path);
    const [stored] =
      textId === undefined
        ? []
        : await this.access.inTransaction((tx) =>
            this.texts.readTexts(tx, step.storyId, [textId]),
          );
    if (stored?.state === 'erased') {
      throw new StoryErased(step.storyId);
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
    {
      proposal,
      paths,
    }: {
      readonly proposal: Proposal;
      readonly paths: () => Promise<readonly string[]>;
    },
  ): Promise<string[]> {
    const unstorable = unstorableText(proposal);
    if (unstorable.length > 0) {
      return unstorable;
    }
    const { readable, missing } = heldFiles(proposal, await paths());
    const step = { id: attempt.stepId, storyId: attempt.storyId };
    const texts = await this.readTexts(step, readable);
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
      const ref = await this.readCurrentEdition(tx, storyId, actorId);
      const live = await this.library.listLive(tx, ref);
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
              await this.records.countSpoilers(tx, ref.collectionId),
              proposal,
              live,
            )
          : [];
      return [...found, ...past, ...next];
    });
  }

  private async readCurrentEdition(
    tx: Tx,
    storyId: string,
    actorId: string,
  ): Promise<EditionRef> {
    const { libraryId } = await this.access.readConfiguration(tx, storyId);
    const current = await this.managed.getEdition(
      tx,
      toManager(storyId, actorId),
      libraryId,
    );
    if (current.kind !== 'ok') {
      throw new Error('the story Library edition is missing');
    }
    return { collectionId: libraryId, edition: current.edition };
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

  /** The documents to the Library, then the passage; returns its number, one past its base. */
  private async deliver(
    tx: Tx,
    row: StepRow,
    {
      texts,
      requireDeliverable,
    }: {
      readonly texts: SealedTexts | undefined;
      readonly requireDeliverable: () => Promise<void>;
    },
  ): Promise<number> {
    const { step, attempt } = row;
    // Checked under the story lock: nothing is written for an erased story (SP-204).
    if (await this.texts.isScopeErased(tx, step.storyId)) {
      throw new PublicationCancelled();
    }
    await requireDeliverable();
    const checked = checkProposal(attempt.proposal);
    if (!checked.ok || texts === undefined) {
      throw new Error('the sealed proposal does not parse');
    }
    const { proposal } = checked;
    const libraryEdition = await this.commitLibrary(tx, row, {
      proposal,
      files: texts.files,
    });
    const number = step.base + 1;
    const { profile } = captureSchema.parse(step.capture);
    await this.records.savePassage(tx, {
      storyId: step.storyId,
      number,
      title: proposal.title ?? '',
      textId: storedTextId(
        step.storyId,
        await this.texts.putTexts(tx, step.storyId, [texts.passage]),
      ),
      options: proposal.options,
      profileRevision: profile.revision,
      libraryEdition,
      atHand: proposal.atHand,
      stepId: step.id,
    });
    return number;
  }

  /**
   * Commits the proposal's Library edition and classes the documents it created; returns the
   * edition the passage is published with. A Library past its spoiler bound is refused (SP-96).
   */
  private async commitLibrary(
    tx: Tx,
    { step, attempt }: StepRow,
    { proposal, files }: { proposal: Proposal; files: ProposalTexts['files'] },
  ): Promise<number> {
    const ref = await this.readCurrentEdition(
      tx,
      step.storyId,
      attempt.actorId,
    );
    const live = await this.library.listLive(tx, ref);
    const held = await this.records.countSpoilers(tx, ref.collectionId);
    if (pastSpoilerLimit(held, proposal, live)) {
      throw new Error('invalid proposal: spoiler-limit');
    }
    const manager = toManager(step.storyId, attempt.actorId);
    const prepared = prepareManagedEdition(manager, {
      collectionId: ref.collectionId,
      operationId: attempt.id,
      baseEdition: ref.edition,
      changes: toLibraryChanges(proposal, live, files),
    });
    if (prepared.kind !== 'ok') {
      throw new Error(
        `proposal edition refused: ${prepared.issues.join('; ')}`,
      );
    }
    const committed = await this.managed.commitEdition(
      tx,
      manager,
      prepared.prepared,
    );
    if (committed.kind !== 'committed' && committed.kind !== 'no-op') {
      throw new Error(`Library edition not committed: ${committed.kind}`);
    }
    if (committed.kind === 'no-op') {
      return ref.edition;
    }
    await this.saveCreatedClasses(tx, ref.collectionId, {
      proposal,
      live,
      changed: committed.changed,
    });
    return committed.edition;
  }

  private async saveCreatedClasses(
    tx: Tx,
    libraryId: string,
    {
      proposal,
      live,
      changed,
    }: {
      readonly proposal: Proposal;
      readonly live: ReadonlyMap<string, LiveDocument>;
      readonly changed: readonly { documentId: string; path: string }[];
    },
  ): Promise<void> {
    const spoiler = new Map(proposal.publish.map((p) => [p.path, p.spoiler]));
    const known = new Set([...live.values()].map((l) => l.documentId));
    const created = changed.filter((c) => !known.has(c.documentId));
    if (created.length > 0) {
      await this.records.saveDocumentClasses(
        tx,
        created.map((c) => ({
          libraryId,
          documentId: c.documentId,
          class:
            spoiler.get(c.path) === false ? 'ordinary' : 'spoiler_sensitive',
        })),
      );
    }
  }
}

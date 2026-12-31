import type { Tx } from '@offscreen/db';
import type { IllustrationOfferService } from '@offscreen/illustrations';
import type {
  PreparedText,
  TextStoreService,
} from '@offscreen/text-versioning/store';
import { PublicationCancelled } from '../../attempts/attempt.errors.js';
import type { StepRow } from '../../attempts/attempt.types.js';
import type { Proposal, SetupProposal } from '../../schemas/proposal.schema.js';
import type { StoryAccessService } from '../../story/story-access.service.js';
import { storedTextId } from '../../story/stored-text.rules.js';
import { captureSchema } from '../../story/stored.schema.js';
import {
  addPassages,
  goesOnSearching,
  SEARCH_GROUP,
  startSearch,
  toSearchResult,
  type PassageSearchResult,
  type ReadPassage,
} from './passage-search.rules.js';
import { keptScene } from './publication.rules.js';
import type { PublishedPassageRepository } from './published-passage.repository.js';

/** A published passage and its words. */
export interface PublishedPassage {
  readonly number: number;
  readonly title: string;
  readonly text: string;
}

/** What a search of the published passages asks: the words, and only passages below a number. */
export interface PublishedSearch {
  readonly words: readonly string[];
  readonly before: number;
}

/** What a publication writes of a passage and of a setup, and what is read and found of passages. */
export class PublishedPassageService {
  constructor(
    private readonly records: Pick<
      PublishedPassageRepository,
      keyof PublishedPassageRepository
    >,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putText' | 'readText' | 'readTexts' | 'isScopeErased'
    >,
    private readonly access: Pick<StoryAccessService, 'inTransaction'>,
    private readonly offers: Pick<IllustrationOfferService, 'read' | 'save'>,
  ) {}

  /** A passage's words, encoded before the publication so that no codec work runs under a lock. */
  async prepare(text: string): Promise<PreparedText> {
    return await this.texts.prepareText(text);
  }

  /** Asked under the story lock before anything is written: an erased story gets nothing (SP-204). */
  async refuseErased(tx: Tx, storyId: string): Promise<void> {
    if (await this.texts.isScopeErased(tx, storyId)) {
      throw new PublicationCancelled();
    }
  }

  /**
   * Saves the passage under the number one past its step's base, with the pictures it offers, and
   * returns that number.
   */
  async savePassage(
    tx: Tx,
    step: StepRow['step'],
    {
      proposal,
      passage,
      paragraphs,
      libraryEdition,
    }: {
      readonly proposal: Proposal;
      readonly passage: PreparedText;
      /** How many paragraphs the text has, which places an offer (SP-418). */
      readonly paragraphs: number;
      readonly libraryEdition: number;
    },
  ): Promise<number> {
    const number = step.base + 1;
    const { profile } = captureSchema.parse(step.capture);
    const scene = await this.settleScene(tx, step, proposal);
    await this.records.savePassage(tx, {
      storyId: step.storyId,
      number,
      title: proposal.title ?? '',
      textId: storedTextId(
        step.storyId,
        await this.texts.putText(tx, step.storyId, passage),
      ),
      options: proposal.options,
      ...(proposal.ends && { ends: true }),
      ...(scene !== undefined && { scene }),
      profileRevision: profile.revision,
      libraryEdition,
      atHand: proposal.atHand,
      stepId: step.id,
    });
    // SP-419: in the passage's transaction. A neighbouring release may have sealed them (SP-426).
    await this.offers.save(
      tx,
      { storyId: step.storyId, passage: number },
      this.offers.read(proposal.pictures, paragraphs),
    );
    return number;
  }

  /** Settled under the story lock, where the passage before this one is known (SP-389). */
  private async settleScene(
    tx: Tx,
    { storyId, base }: StepRow['step'],
    { scene }: Proposal,
  ): Promise<unknown> {
    const before =
      scene === undefined
        ? await this.records.findPassage(tx, storyId, base)
        : undefined;
    return keptScene(scene, before?.scene);
  }

  /** The setup's row makes it the current one (SP-361) and its step finished (SP-363); returns its number. */
  async saveSetup(
    tx: Tx,
    { storyId, setupNumber }: Pick<StepRow['step'], 'storyId' | 'setupNumber'>,
    {
      atHand,
      libraryEdition,
    }: Pick<SetupProposal, 'atHand'> & { readonly libraryEdition: number },
  ): Promise<number> {
    if (setupNumber === null) {
      throw new Error('a setup step has no number');
    }
    await this.records.saveSetup(tx, {
      storyId,
      number: setupNumber,
      libraryEdition,
      atHand,
    });
    return setupNumber;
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
      const text = await this.texts.readText(tx, storyId, row.textId);
      return text === undefined
        ? undefined
        : { number: row.number, title: row.title, text };
    });
  }

  /** The story's passages that hold the words, read from the newest back, in groups (SP-413). */
  async searchPublished(
    storyId: string,
    { words, before }: PublishedSearch,
  ): Promise<PassageSearchResult> {
    let progress = startSearch(before);
    while (goesOnSearching(progress)) {
      const group = await this.readGroup(storyId, progress.before);
      progress = addPassages(progress, words, group);
    }
    return toSearchResult(progress);
  }

  /** In a transaction of its own: published passages never change. */
  private async readGroup(
    storyId: string,
    before: number,
  ): Promise<ReadPassage[]> {
    return await this.access.inTransaction(async (tx) => {
      const rows = await this.records.findPassagesBefore(
        tx,
        storyId,
        before,
        SEARCH_GROUP,
      );
      const read = await this.texts.readTexts(
        tx,
        storyId,
        rows.map((row) => row.textId),
      );
      return rows.map(({ number, title }, index) => {
        const text = read[index];
        return {
          number,
          title,
          text: text?.state === 'present' ? text.text : undefined,
        };
      });
    });
  }
}

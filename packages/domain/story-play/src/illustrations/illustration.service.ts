import type { Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import {
  requestIllustrationInputSchema,
  requestOfferedIllustrationInputSchema,
  type RequestIllustrationInput,
} from '../schemas/shapes.schema.js';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import { Refused, StoryPlayUnavailable } from '../story/story-play.errors.js';
import type { Actor, Refusal, Result } from '../story/story-play.types.js';
import type { IllustrationPassageRepository } from './illustration-passage.repository.js';
import { toReaderPictures, toStoryRefusal } from './illustration.rules.js';
import type { Illustration, Picture } from '@offscreen/illustrations/schemas';
import type {
  IllustrationRead,
  IllustrationRecordsService,
} from '@offscreen/illustrations';

export interface IllustrationRequested {
  readonly illustrationId: string;
  /** True when a live illustration was already there and nothing was opened. */
  readonly replayed: boolean;
}

/** A request by passage, or for one of the pictures that the passage offers. */
type Asked = RequestIllustrationInput & {
  readonly offered?: {
    readonly offer: number;
    readonly lastAttempt: string | null;
  };
};

/** SP-420: the image of an offer is named by its number too. */
const addressSchema = requestOfferedIllustrationInputSchema
  .pick({ storyId: true, passage: true, offer: true })
  .partial({ offer: true });

/** A participant's illustrations: asking and reading. */
export class IllustrationService {
  constructor(
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'lockForPlay' | 'mayRead' | 'mayPlay' | 'readMode'
    >,
    private readonly records: Pick<
      IllustrationRecordsService,
      | 'open'
      | 'openOffered'
      | 'find'
      | 'listPictures'
      | 'countShown'
      | 'findShownJob'
      | 'readImage'
    >,
    private readonly passages: Pick<
      IllustrationPassageRepository,
      'findPassageTextId'
    >,
    private readonly texts: Pick<TextStoreService, 'isScopeErased'>,
    private readonly spending: Pick<
      SpendingService,
      'inTransaction' | 'lockPayer'
    >,
    private readonly host: Pick<
      StoryHostClient,
      'launchIllustration' | 'announce'
    >,
  ) {}

  /** SP-208, SP-212: opens one funded image job for a published passage, or answers its live one. */
  async request(
    actor: Actor,
    raw: unknown,
  ): Promise<Result<IllustrationRequested>> {
    const parsed = requestIllustrationInputSchema.safeParse(raw);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    return await this.ask(actor, parsed.data);
  }

  /** SP-420, SP-421: the same for one of the pictures that a passage offers. */
  async requestOffered(
    actor: Actor,
    raw: unknown,
  ): Promise<Result<IllustrationRequested>> {
    const parsed = requestOfferedIllustrationInputSchema.safeParse(raw);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const { offer, lastAttempt, ...at } = parsed.data;
    return await this.ask(actor, { ...at, offered: { offer, lastAttempt } });
  }

  /** The request in one finance transaction; what it newly opened is started after the commit. */
  private async ask(
    actor: Actor,
    input: Asked,
  ): Promise<Result<IllustrationRequested>> {
    const outcome = await this.spending.inTransaction((funding) =>
      this.admit(funding, actor, input),
    );
    if ('refused' in outcome) {
      return outcome;
    }
    const { jobId, ...requested } = outcome;
    if (!requested.replayed) {
      const { illustrationId } = requested;
      await this.host.launchIllustration({ illustrationId, jobId });
      await this.host.announce(input.storyId);
    }
    return requested;
  }

  /**
   * SP-217: the image of a shown illustration, for an actor who can read the story now. A missing,
   * erased or foreign story, a removed member, a pending or failed illustration, another passage's
   * illustration and bytes that are missing or do not match their digest all answer `not_found` (SP-99);
   * an image that cannot be read for now is `StoryPlayUnavailable` (SP-240). A reader who `holds` the
   * image of the recorded digest is told that it is unchanged, after the same checks (SP-347).
   */
  async readImage(
    actor: Actor,
    at: unknown,
    holds?: (digest: string) => boolean,
  ): Promise<IllustrationRead | Refusal> {
    const address = addressSchema.safeParse(at);
    if (!address.success) {
      return { refused: 'not_found' };
    }
    const shown = await this.findReadable(actor, address.data);
    if (shown === undefined) {
      return { refused: 'not_found' };
    }
    const { jobId, digest } = shown;
    if (holds?.(digest) === true) {
      return { digest, unchanged: true };
    }
    const image = await this.records.readImage(jobId);
    if (image === 'unavailable') {
      throw new StoryPlayUnavailable('image');
    }
    return image === 'not_found'
      ? { refused: 'not_found' }
      : { ...image, digest };
  }

  /**
   * SP-213: what a passage's illustration offers or shows to this actor; absent when the story's
   * mode has no generator, and nothing is offered to an actor who cannot play.
   */
  async offerFor(
    tx: Tx,
    actor: Actor,
    row: { readonly storyId: string; readonly number: number },
  ): Promise<Illustration | undefined> {
    const { storyId, number: passage } = row;
    const mode = await this.access.readMode(tx, storyId);
    const offer = await this.records.find(tx, { storyId, passage, mode });
    if (
      (offer?.state === 'none' || offer?.state === 'failed') &&
      !(await this.access.mayPlay(tx, actor, storyId))
    ) {
      return undefined;
    }
    return offer;
  }

  /**
   * SP-422, SP-423: the pictures of a passage with offers, as far as the actor is given them; none
   * for a passage without offers or of an erased story. The caller has checked that the actor may
   * read the story and that the passage is published.
   */
  async picturesFor(
    tx: Tx,
    actor: Actor,
    row: { readonly storyId: string; readonly number: number },
  ): Promise<Picture[] | undefined> {
    const { storyId, number: passage } = row;
    const mode = await this.access.readMode(tx, storyId);
    const pictures = await this.records.listPictures(tx, {
      storyId,
      passage,
      mode,
    });
    if (
      pictures === undefined ||
      (await this.texts.isScopeErased(tx, storyId))
    ) {
      return undefined;
    }
    return (await this.access.mayPlay(tx, actor, storyId))
      ? pictures
      : toReaderPictures(pictures);
  }

  /** SP-424: the shown pictures of those of the published passages that have offers. */
  async countsFor(
    tx: Tx,
    storyId: string,
    passages: readonly number[],
  ): Promise<ReadonlyMap<number, number>> {
    const counts = await this.records.countShown(tx, storyId, passages);
    return counts.size > 0 && (await this.texts.isScopeErased(tx, storyId))
      ? new Map()
      : counts;
  }

  /** The shown illustration at an address, if the actor can read the story now and it is not erased. */
  private async findReadable(
    actor: Actor,
    {
      storyId,
      passage,
      offer,
    }: {
      readonly storyId: string;
      readonly passage: number;
      readonly offer?: number | undefined;
    },
  ) {
    return await this.access.inTransaction(async (tx) => {
      if (
        !(await this.access.mayRead(tx, actor, storyId)) ||
        (await this.texts.isScopeErased(tx, storyId))
      ) {
        return undefined;
      }
      return await this.records.findShownJob(tx, storyId, passage, offer);
    });
  }

  /** The payer first, then play authority, a live story and a published passage; anything else is `not_found`. */
  private async admit(
    { tx, financeLock }: FundedTransaction,
    actor: Actor,
    { storyId, passage, offered }: Asked,
  ): Promise<IllustrationRequested & { readonly jobId: string }> {
    const accountId = await this.spending.lockPayer({ tx, financeLock }, actor);
    await this.access.lockForPlay(tx, actor, storyId);
    if (
      (await this.texts.isScopeErased(tx, storyId)) ||
      (await this.passages.findPassageTextId(tx, storyId, passage)) ===
        undefined
    ) {
      throw new Refused({ refused: 'not_found' });
    }
    const request = {
      storyId,
      passage,
      actorId: actor.userId,
      accountId,
      mode: await this.access.readMode(tx, storyId),
    };
    const opened =
      offered === undefined
        ? await this.records.open(tx, financeLock, request)
        : await this.records.openOffered(tx, financeLock, {
            ...request,
            ...offered,
          });
    if ('refused' in opened) {
      // Thrown inside the transaction, so that nothing of the request stays.
      this.refuse(opened);
    }
    return opened;
  }

  private refuse(refused: Parameters<typeof toStoryRefusal>[0]): never {
    const refusal = toStoryRefusal(refused);
    if (refusal !== undefined) {
      throw new Refused(refusal);
    }
    const answer = 'code' in refused ? refused.code : refused.refused;
    throw new Error(`Usage refused the operation: ${answer}`);
  }
}

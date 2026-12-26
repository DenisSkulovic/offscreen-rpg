import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import {
  IMAGE_JOB_LIFETIME_MS,
  type ModelExecutionServices,
} from '@offscreen/model-execution';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { Illustration } from '../schemas/responses.schema.js';
import {
  requestIllustrationInputSchema,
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
import type { IllustrationRepository } from './illustration.repository.js';
import { ILLUSTRATION_CONSUMER, toProgress } from './illustration.rules.js';

export interface IllustrationRequested {
  readonly illustrationId: string;
  /** True when the passage already had a live illustration and nothing was opened. */
  readonly replayed: boolean;
}

/** The stored image of a shown illustration. */
export interface IllustrationImage {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

/** Who asks for an illustration of which passage, and who pays for it. */
interface Request {
  readonly actor: Actor;
  readonly input: RequestIllustrationInput;
  readonly accountId: string;
}

const addressSchema = requestIllustrationInputSchema.pick({
  storyId: true,
  passage: true,
});

/** A participant's illustrations: asking, reading, restarting and discarding. */
export class IllustrationService {
  constructor(
    private readonly access: Pick<
      StoryAccessService,
      'inTransaction' | 'lockForPlay' | 'mayRead' | 'mayPlay' | 'readMode'
    >,
    private readonly records: Pick<
      IllustrationRepository,
      keyof IllustrationRepository
    >,
    private readonly texts: Pick<TextStoreService, 'isScopeErased'>,
    private readonly spending: Pick<
      SpendingService,
      'inTransaction' | 'lockPayer' | 'openOperation'
    >,
    private readonly jobs: Pick<
      ModelExecutionServices['imageJobs'],
      'quote' | 'open' | 'read' | 'listPending' | 'queueDisposals'
    >,
    private readonly host: Pick<
      StoryHostClient,
      'launchIllustration' | 'startIllustration' | 'announce'
    >,
  ) {}

  /** SP-208 to SP-212: opens one funded image job for a published passage, or answers its live one. */
  async request(
    actor: Actor,
    raw: unknown,
  ): Promise<Result<IllustrationRequested>> {
    const parsed = requestIllustrationInputSchema.safeParse(raw);
    if (!parsed.success) {
      return { refused: 'invalid_request' };
    }
    const input = parsed.data;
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
   * an image that cannot be read for now is `StoryPlayUnavailable` (SP-240).
   */
  async readImage(
    actor: Actor,
    at: unknown,
  ): Promise<IllustrationImage | Refusal> {
    const address = addressSchema.safeParse(at);
    if (!address.success) {
      return { refused: 'not_found' };
    }
    const { storyId, passage } = address.data;
    const shown = await this.access.inTransaction(async (tx) => {
      if (
        !(await this.access.mayRead(tx, actor, storyId)) ||
        (await this.texts.isScopeErased(tx, storyId))
      ) {
        return undefined;
      }
      return await this.records.findShown(tx, storyId, passage);
    });
    if (shown === undefined) {
      return { refused: 'not_found' };
    }
    const image = await this.jobs.read(shown.jobId);
    if (image === 'unavailable') {
      throw new StoryPlayUnavailable('image');
    }
    return image === 'not_found' ? { refused: 'not_found' } : image;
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
    const quoted = this.jobs.quote(await this.access.readMode(tx, storyId));
    if (quoted === undefined) {
      return undefined;
    }
    const latest = await this.records.findLatest(tx, storyId, passage);
    const progress = toProgress(latest);
    if (progress !== undefined) {
      return progress;
    }
    if (!(await this.access.mayPlay(tx, actor, storyId))) {
      return undefined;
    }
    return {
      state: latest === undefined ? 'none' : 'failed',
      maximum: String(quoted.quoteMicrousd),
    };
  }

  /**
   * SP-221: the jobs still pending are started again, oldest first up to the row limit. A running
   * Workflow is left alone and a lost start is made good; a restart sends nothing a second time
   * because the job's record guards the submission (SP-215).
   */
  async recover(
    limits: { readonly rows: number },
    signal: AbortSignal,
  ): Promise<void> {
    const pending = await this.jobs.listPending(
      ILLUSTRATION_CONSUMER,
      limits.rows,
    );
    const errors: unknown[] = [];
    for (const { jobId, subject } of pending) {
      if (signal.aborted) {
        break;
      }
      try {
        await this.host.startIllustration({ illustrationId: subject, jobId });
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'recovery of some illustrations failed');
    }
  }

  /**
   * SP-218: in the erasure's transaction, the story's illustration records, which are derived
   * copies, are deleted and their jobs' stored images and provider jobs are queued for disposal
   * (the recovery pass works the queue). A job still pending meets the erasure as a subject that
   * is gone and closes its own funded operation.
   */
  async eraseScope(tx: Tx, storyId: string): Promise<void> {
    const jobIds = await this.records.deleteByStory(tx, storyId);
    await this.jobs.queueDisposals(tx, jobIds);
  }

  /** The payer first, then play authority, a live story and a published passage; anything else is `not_found`. */
  private async admit(
    funding: FundedTransaction,
    actor: Actor,
    input: RequestIllustrationInput,
  ): Promise<IllustrationRequested & { readonly jobId: string }> {
    const { tx } = funding;
    const { storyId, passage } = input;
    const accountId = await this.spending.lockPayer(funding, actor);
    await this.access.lockForPlay(tx, actor, storyId);
    if (
      (await this.texts.isScopeErased(tx, storyId)) ||
      !(await this.records.isPublished(tx, storyId, passage))
    ) {
      throw new Refused({ refused: 'not_found' });
    }
    const existing = await this.records.findLive(tx, storyId, passage);
    if (existing !== undefined) {
      const { id: illustrationId, jobId } = existing;
      return { illustrationId, jobId, replayed: true };
    }
    const opened = await this.open(funding, { actor, input, accountId });
    return { ...opened, replayed: false };
  }

  /** SP-212: the one funded operation, its job and the illustration record, in the finance transaction. */
  private async open(
    funding: FundedTransaction,
    { actor, input, accountId }: Request,
  ): Promise<{ illustrationId: string; jobId: string }> {
    const { tx } = funding;
    const { storyId, passage } = input;
    const mode = await this.access.readMode(tx, storyId);
    const allocation = this.confirmQuote(mode, input.maximum);
    const illustrationId = randomUUID();
    const operationId = await this.spending.openOperation(funding, {
      taskKey: `story-play:illustration:${illustrationId}`,
      mode,
      accountId,
      allocations: [allocation],
      maxAttempts: 1,
      // The job's own lifetime (MEX-175).
      deadline: new Date(
        this.records.now().getTime() + IMAGE_JOB_LIFETIME_MS,
      ).toISOString(),
      actorId: actor.userId,
      purpose: 'story-illustration',
      storyId,
    });
    const jobId = await this.jobs.open(tx, {
      operationId,
      consumer: ILLUSTRATION_CONSUMER,
      subject: illustrationId,
      route: mode,
      now: this.records.now(),
    });
    await this.records.insert(tx, {
      id: illustrationId,
      storyId,
      passageNumber: passage,
      actorId: actor.userId,
      jobId,
    });
    return { illustrationId, jobId };
  }

  /** SP-209 to SP-211: the allocation of the mode's generator, at the maximum the participant saw. */
  private confirmQuote(mode: string, maximum: string) {
    const quoted = this.jobs.quote(mode);
    if (quoted === undefined) {
      throw new Refused({ refused: 'writing_unavailable' });
    }
    const { quoteMicrousd, allocation } = quoted;
    if (BigInt(maximum) !== quoteMicrousd) {
      throw new Refused({
        refused: 'maximum_changed',
        maximum: String(quoteMicrousd),
      });
    }
    return allocation;
  }
}

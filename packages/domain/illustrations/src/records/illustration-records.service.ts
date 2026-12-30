import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import {
  IMAGE_JOB_LIFETIME_MS,
  type ImageJobRecordServices,
} from '@offscreen/image-jobs';
import type {
  FinanceLock,
  OpenInput,
  UsageServices,
} from '@offscreen/usage/composition';
import type { IllustrationOfferService } from '../offers/illustration-offer.service.js';
import type { IllustrationRepository } from './illustration.repository.js';
import {
  ILLUSTRATION_CONSUMER,
  isLive,
  toDescriptionAllocation,
  toPassagePictures,
  toProgress,
} from './illustration.rules.js';
import type { Illustration } from '../schemas/illustration.schema.js';
import type {
  DescribingRoutes,
  IllustrationImage,
  IllustrationOpening,
  IllustrationToOpen,
  OfferedIllustrationOpening,
  OfferedIllustrationToOpen,
  PassagePicture,
} from './illustration.types.js';

type Jobs = ImageJobRecordServices['imageJobs'];

/** IL-3: the image, and its description, which is sent again only when proven unsent. */
const OPERATION_ATTEMPTS = 4;

/** What one opening holds, and for an offer which one and at what size. */
interface Order {
  readonly allocations: OpenInput['allocations'];
  readonly maxAttempts: number;
  readonly offerNumber?: number;
  readonly size?: { readonly width: number; readonly height: number };
}

/** A passage's illustrations and their funded image jobs: opened, listed, read, started again and erased. */
export class IllustrationRecordsService {
  constructor(
    private readonly records: Pick<
      IllustrationRepository,
      keyof IllustrationRepository
    >,
    private readonly operations: Pick<
      UsageServices['operations'],
      'openOperation'
    >,
    private readonly jobs: Pick<
      Jobs,
      'quote' | 'open' | 'read' | 'startPending' | 'queueDisposals'
    >,
    private readonly routes: DescribingRoutes,
    private readonly offers: Pick<
      IllustrationOfferService,
      'list' | 'sizeOf' | 'eraseScope'
    >,
  ) {}

  /**
   * IL-1 to IL-4, IL-37: by passage, answers the passage's live illustration, or opens one funded
   * image job and its record in the caller's finance transaction. A refusal is returned: the caller
   * rolls back.
   */
  async open(
    tx: Tx,
    financeLock: FinanceLock,
    request: IllustrationToOpen,
  ): Promise<IllustrationOpening> {
    const { storyId, passage, mode } = request;
    if ((await this.offers.list(tx, request)).length > 0) {
      return { refused: 'not_found' };
    }
    const existing = await this.records.findLive(tx, storyId, passage);
    if (existing !== undefined) {
      const { id: illustrationId, jobId } = existing;
      return { illustrationId, jobId, replayed: true };
    }
    const allocations = this.allocate(mode);
    if (allocations === undefined) {
      return { refused: 'no_generator' };
    }
    return await this.openFunded(tx, financeLock, request, {
      allocations,
      maxAttempts: OPERATION_ATTEMPTS,
    });
  }

  /**
   * IL-28 to IL-31: by offer, as `open` does by passage. The caller holds the story's lock, so two
   * requests for one offer do not both find it free; the database refuses a second live one (IL-45).
   */
  async openOffered(
    tx: Tx,
    financeLock: FinanceLock,
    request: OfferedIllustrationToOpen,
  ): Promise<OfferedIllustrationOpening> {
    const { storyId, passage, offer: number, mode } = request;
    const offers = await this.offers.list(tx, request);
    const offer = offers.find((one) => one.number === number);
    if (offer?.prompt == null) {
      return { refused: 'not_found' };
    }
    const attempts = await this.records.findAttempts(tx, storyId, passage);
    const latest = attempts.find((one) => one.offer === number);
    if (latest && isLive(latest)) {
      const { id: illustrationId, jobId } = latest;
      return { illustrationId, jobId, replayed: true };
    }
    if ((latest?.id ?? null) !== request.lastAttempt) {
      return { refused: 'out_of_date' };
    }
    const size = this.offers.sizeOf(offer.shape ?? 'landscape');
    const quoted = this.jobs.quote(mode, size);
    if (quoted === undefined) {
      return { refused: 'no_generator' };
    }
    return await this.openFunded(tx, financeLock, request, {
      allocations: [quoted.allocation],
      maxAttempts: 1,
      offerNumber: number,
      size,
    });
  }

  /**
   * IL-33, IL-34, IL-49: the pictures of a passage with offers; none for a passage without offers,
   * whose illustration `find` answers. Who is told of what is the caller's to decide.
   */
  async listPictures(
    tx: Tx,
    at: {
      readonly storyId: string;
      readonly passage: number;
      readonly mode: IllustrationToOpen['mode'];
    },
  ): Promise<PassagePicture[] | undefined> {
    const offers = await this.offers.list(tx, at);
    if (offers.length === 0) {
      return undefined;
    }
    const attempts = await this.records.findAttempts(
      tx,
      at.storyId,
      at.passage,
    );
    return toPassagePictures(offers, attempts, {
      canBeDrawn: this.jobs.quote(at.mode) !== undefined,
      now: this.records.now(),
    });
  }

  /** IL-35: the shown illustrations of each of the passages that has offers. */
  async countShown(
    tx: Tx,
    storyId: string,
    passages: readonly number[],
  ): Promise<ReadonlyMap<number, number>> {
    const counts = await this.records.countShown(tx, storyId, passages);
    return new Map(counts.map(({ passage, shown }) => [passage, shown]));
  }

  /**
   * IL-5: what a passage's illustration shows, or that one can be asked for; absent when the mode
   * has no generator, or nothing shows and none can be paid for. Who is told of an offer is the caller's
   * to decide.
   */
  async find(
    tx: Tx,
    at: {
      readonly storyId: string;
      readonly passage: number;
      readonly mode: IllustrationToOpen['mode'];
    },
  ): Promise<Illustration | undefined> {
    if (
      this.jobs.quote(at.mode) === undefined ||
      (await this.offers.list(tx, at)).length > 0
    ) {
      return undefined;
    }
    const latest = await this.records.findLatest(tx, at.storyId, at.passage);
    const progress = toProgress(latest);
    if (progress !== undefined) {
      return progress;
    }
    // IL-38: without an illustration there is nothing to ask for.
    return latest && this.allocate(at.mode) && { state: 'failed' };
  }

  /** IL-6: the image job of the shown illustration of an offer, or that by passage, and its digest. */
  async findShownJob(
    tx: Tx,
    storyId: string,
    passage: number,
    offer?: number,
  ): Promise<{ readonly jobId: string; readonly digest: string } | undefined> {
    const shown = await this.records.findShown(tx, storyId, passage, offer);
    // A delivered job holds its digest (IMJ-79).
    if (!shown?.digest) {
      return undefined;
    }
    return { jobId: shown.jobId, digest: shown.digest };
  }

  async readImage(
    jobId: string,
  ): Promise<IllustrationImage | 'not_found' | 'unavailable'> {
    return await this.jobs.read(jobId);
  }

  /**
   * IL-11: Image Jobs starts the pending jobs again, oldest first up to the row limit, each
   * under its illustration's id.
   */
  async startPending(
    pass: { readonly rows: number; readonly signal: AbortSignal },
    start: (job: {
      readonly illustrationId: string;
      readonly jobId: string;
    }) => Promise<void>,
  ): Promise<void> {
    await this.jobs.startPending(
      ILLUSTRATION_CONSUMER,
      { rows: pass.rows, signal: pass.signal },
      ({ jobId, subject }) => start({ illustrationId: subject, jobId }),
    );
  }

  /**
   * IL-12: in the erasure's transaction, the story's illustration records, which are derived
   * copies, are deleted and their jobs' stored images and provider jobs are queued for disposal
   * (the recovery pass works the queue). A job still pending meets the erasure as a subject that
   * is gone and closes its own funded operation. The story's offers are deleted after the records
   * that name them (IL-36).
   */
  async eraseScope(tx: Tx, storyId: string): Promise<void> {
    const jobIds = await this.records.deleteByStory(tx, storyId);
    await this.offers.eraseScope(tx, storyId);
    await this.jobs.queueDisposals(tx, jobIds);
  }

  /**
   * IL-4: what a new picture holds, the image's amount and the description's; none without a
   * generator or without a description's amount.
   */
  private allocate(
    mode: IllustrationToOpen['mode'],
  ): OpenInput['allocations'] | undefined {
    const quoted = this.jobs.quote(mode);
    const description = toDescriptionAllocation(this.routes[mode]);
    return quoted && description && [quoted.allocation, description];
  }

  /** IL-3, IL-4, IL-31: the one funded operation, its job and the illustration record. */
  private async openFunded(
    tx: Tx,
    financeLock: FinanceLock,
    request: IllustrationToOpen,
    { allocations, maxAttempts, offerNumber, size }: Order,
  ): Promise<IllustrationOpening> {
    const { storyId, passage, actorId, accountId, mode } = request;
    const illustrationId = randomUUID();
    const opened = await this.operations.openOperation(tx, financeLock, {
      taskKey: `story-play:illustration:${illustrationId}`,
      mode,
      accountId,
      allocations,
      maxAttempts,
      // The job's own lifetime (IMJ-89).
      deadline: new Date(
        this.records.now().getTime() + IMAGE_JOB_LIFETIME_MS,
      ).toISOString(),
      actorId,
      purpose: 'story-illustration',
      storyId,
    });
    if (opened.kind === 'refused') {
      return { refused: 'not_funded', code: opened.code };
    }
    if (opened.kind !== 'opened') {
      throw new Error(`unexpected operation outcome: ${opened.kind}`);
    }
    const jobId = await this.jobs.open(tx, {
      operationId: opened.operationId,
      consumer: ILLUSTRATION_CONSUMER,
      subject: illustrationId,
      route: mode,
      now: this.records.now(),
      ...(size && { size }),
    });
    await this.records.insert(tx, {
      id: illustrationId,
      storyId,
      passageNumber: passage,
      ...(offerNumber !== undefined && { offerNumber }),
      actorId,
      jobId,
    });
    return { illustrationId, jobId, replayed: false };
  }
}

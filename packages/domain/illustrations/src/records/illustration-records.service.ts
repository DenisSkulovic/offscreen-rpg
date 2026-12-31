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
  toPassagePictures,
} from './illustration.rules.js';
import type {
  IllustrationImage,
  IllustrationOpening,
  IllustrationToOpen,
  OfferedIllustrationOpening,
  OfferedIllustrationToOpen,
  PassagePicture,
} from './illustration.types.js';

type Jobs = ImageJobRecordServices['imageJobs'];

/** What one opening holds, and the size of its image. */
interface Order {
  readonly allocation: OpenInput['allocations'][number];
  readonly size: { readonly width: number; readonly height: number };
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
    private readonly offers: Pick<
      IllustrationOfferService,
      'list' | 'sizeOf' | 'eraseScope'
    >,
  ) {}

  /**
   * IL-3, IL-28 to IL-31: answers the offer's live illustration, or opens one funded image job and
   * its record in the caller's finance transaction. A refusal is returned: the caller rolls back.
   * The caller holds the story's lock, so two requests for one offer do not both find it free; the
   * database refuses a second live one (IL-45).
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
      allocation: quoted.allocation,
      size,
    });
  }

  /**
   * IL-33, IL-34, IL-49: the pictures of a passage with offers; none for a passage without offers.
   * Who is told of what is the caller's to decide.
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

  /** IL-6: the image job of the shown illustration of an offer, and its digest. */
  async findShownJob(
    tx: Tx,
    storyId: string,
    passage: number,
    offer: number,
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
   * under its illustration's id and with who asked for it.
   */
  async startPending(
    pass: { readonly rows: number; readonly signal: AbortSignal },
    start: (job: {
      readonly illustrationId: string;
      readonly jobId: string;
      /** None where the record is gone: the job still has to run, to close its operation. */
      readonly actorId: string | undefined;
    }) => Promise<void>,
  ): Promise<void> {
    await this.jobs.startPending(
      ILLUSTRATION_CONSUMER,
      { rows: pass.rows, signal: pass.signal },
      async ({ jobId, subject }) => {
        const record = await this.records.findCommitted(subject);
        await start({
          illustrationId: subject,
          jobId,
          actorId: record?.actorId,
        });
      },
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

  /** IL-3, IL-31: the one funded operation, its job and the illustration record. */
  private async openFunded(
    tx: Tx,
    financeLock: FinanceLock,
    request: OfferedIllustrationToOpen,
    { allocation, size }: Order,
  ): Promise<IllustrationOpening> {
    const { storyId, passage, offer, actorId, accountId, mode } = request;
    const illustrationId = randomUUID();
    const opened = await this.operations.openOperation(tx, financeLock, {
      taskKey: `story-play:illustration:${illustrationId}`,
      mode,
      accountId,
      allocations: [allocation],
      // The image is sent once.
      maxAttempts: 1,
      // The job's own lifetime (IMJ-89).
      deadline: new Date(
        this.records.now().getTime() + IMAGE_JOB_LIFETIME_MS,
      ).toISOString(),
      actorId,
      purpose: 'story-illustration',
      subjectId: storyId,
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
      size,
    });
    await this.records.insert(tx, {
      id: illustrationId,
      storyId,
      passageNumber: passage,
      offerNumber: offer,
      actorId,
      jobId,
    });
    return { illustrationId, jobId, replayed: false };
  }
}

import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type { Tx } from '@offscreen/db';
import type { AttemptView, FinanceLock } from '@offscreen/usage/composition';
import type { modelImageJob } from './db/tables/index.js';
import type { ImageJobFailure } from './db/image-job-failure.types.js';
import type { JobNoticeState } from './job-notice.state.js';

/** What `admit` answers (IMJ-8): the subject may go on, may not, or no longer exists. */
export type Admission = 'continue' | 'stop' | 'gone';

export type ImageJobOutcome =
  | { readonly kind: 'delivered' }
  | { readonly kind: 'failed'; readonly reason: ImageJobFailure };

/** The size of an image in pixels (IMJ-97). */
export interface JobSize {
  readonly width: number;
  readonly height: number;
}

/** What the consumer's words are made under (IMJ-94). */
export interface PromptCall {
  readonly operationId: string;
  readonly execution: string;
  /** The latest time the job can be sent. */
  readonly deadline: Date;
}

/** What the job needs from its consumer (IMJ-5 to IMJ-8, IMJ-44, IMJ-49). */
export interface ImageJobConsumer {
  /** Takes the consumer's lock for the subject; every job transaction takes it after the finance lock. */
  readonly lock: (tx: Tx, subject: string) => Promise<void>;
  /** Read-only: no Usage call. */
  readonly admit: (tx: Tx, subject: string) => Promise<Admission>;
  /** The text to send, or none (IMJ-21); outside any transaction, and never stored by the job. */
  readonly prompt: (
    subject: string,
    call: PromptCall,
    signal: AbortSignal,
  ) => Promise<string | undefined>;
  /** Writes what the end means for the subject. It cannot refuse. */
  readonly finish: (
    tx: Tx,
    subject: string,
    outcome: ImageJobOutcome,
  ) => Promise<void>;
  /** After the commit of a finish; best-effort. */
  readonly notify: (subject: string) => void | Promise<void>;
}

/** The generators by route key (IMJ-2). */
export type ImageGenerators = Readonly<Partial<Record<string, ImageGenerator>>>;

export type ImageJobRow = typeof modelImageJob.$inferSelect;

/** A queued disposal with what its job's record holds of the provider. */
export interface ImageJobDisposalRow {
  readonly id: string;
  readonly requestId: string | null;
  readonly route: string;
}

/** What ordering a job came to (IMJ-24): a supplier was given it, or the job is over. */
export interface ImageJobOrder {
  readonly kind: 'sent' | 'ended';
}

/** What is asked for is not there yet: ask again after the pause, while the job's time lasts. */
export interface ImageJobNotReady {
  readonly kind: 'waiting';
  readonly pollMs: number;
}

/** How a job ended, as the Workflow carries it to the last Activity; a failure brings its own charge evidence. */
export type ImageJobEnd =
  | { readonly kind: 'completed' | 'timeout' | 'lost' }
  | { readonly kind: 'failed'; readonly charge: ChargeEvidence };

/** What one finish came to. */
export type ImageJobFinish = { readonly kind: 'ended' } | ImageJobNotReady;

/** One finance transaction of a job, under the consumer's lock (lock order: Usage, then the consumer). */
export interface JobScope {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  readonly notice: JobNoticeState;
}

/** A job's attempt ends in Usage: released (never authorized), released unsent, or settled. */
export interface AttemptEnding {
  readonly of: AttemptView;
  readonly as: 'release' | 'not_sent' | 'settle';
  /** What the provider stated it cost, when it did (IMJ-32). */
  readonly charge?: ChargeEvidence | undefined;
}

export interface JobEnding {
  readonly failure: ImageJobFailure;
  readonly submission?: ImageJobRow['submission'];
  /** The provider's request id, when this ending learned one the record does not hold yet. */
  readonly requestId?: string;
  readonly attempt?: AttemptEnding;
}

/** What the job's row records of its stored image (IMJ-79). */
export interface StoredImage {
  readonly contentType: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly imageSha256: string;
}

/** A delivered job's stored image. */
export interface JobImage {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export type AcquireImage = () => ReturnType<ImageGenerator['acquire']>;

/** What finishing found out: the charge the provider stated, if any, and why the job fails or how to get the image. */
export type JobFinding = { readonly charge?: ChargeEvidence } & (
  { readonly failure: ImageJobFailure } | { readonly acquire: AcquireImage }
);

/** A read of what the supplier made that may answer on another try (IMJ-100). */
export type Unanswered = 'unanswered';

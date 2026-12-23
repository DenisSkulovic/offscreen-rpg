import type { UsageServices } from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { modelImageJob } from '../db/tables.js';
import type { IMAGE_JOB_FAILURES } from './failures.js';

/** What `admit` answers (MEX-32): the subject may go on, may not, or no longer exists. */
export type Admission = 'continue' | 'stop' | 'gone';

/** MEX-45: why a job ended without an image; the closed set, which the table's check repeats. */
export type ImageJobFailure = (typeof IMAGE_JOB_FAILURES)[number];

export type ImageJobOutcome =
  | { readonly kind: 'delivered' }
  | { readonly kind: 'failed'; readonly reason: ImageJobFailure };

/** What the job needs from its consumer (MEX-30 to MEX-32, MEX-43, MEX-44). */
export interface ImageJobConsumer {
  /** Takes the consumer's lock for the subject; every job transaction takes it after the finance lock. */
  readonly lock: (tx: Tx, subject: string) => Promise<void>;
  /** Read-only: no Usage call. */
  readonly admit: (tx: Tx, subject: string) => Promise<Admission>;
  /** The text to send, or none. Never stored by the job. */
  readonly prompt: (tx: Tx, subject: string) => Promise<string | undefined>;
  /** Writes what the end means for the subject. It cannot refuse. */
  readonly finish: (
    tx: Tx,
    subject: string,
    outcome: ImageJobOutcome,
  ) => Promise<void>;
  /** After the commit of a finish; best-effort. */
  readonly notify: (subject: string) => void | Promise<void>;
}

export interface ImageJobDeps {
  /** Where Usage is reached: the real one unless a unit test gives its fake (USG-72). */
  readonly usage?: UsageServices | undefined;
  readonly db: Db;
  readonly clock: () => Date;
  /** The generators by route key (MEX-28). */
  readonly generators: Readonly<Partial<Record<string, ImageGenerator>>>;
  readonly storage: ObjectStorage;
  readonly consumer: ImageJobConsumer;
}

export type ImageJobRow = typeof modelImageJob.$inferSelect;

/**
 * What the Workflow does next (MEX-38); the provider's image URL never travels through it. The
 * Workflow holds no rule: it waits the delay, calls the Activity the answer names and repeats.
 */
export type ImageJobStep =
  | { readonly next: 'end' | 'submit' | 'cancel' }
  | { readonly next: 'poll'; readonly pollMs: number }
  | { readonly next: 'finish'; readonly end: ImageJobEnd };

/** How a job ended, as the Workflow carries it to the last Activity; a failure brings its own charge evidence. */
export type ImageJobEnd =
  | { readonly kind: 'completed' | 'timeout' | 'lost' }
  | { readonly kind: 'failed'; readonly charge: ChargeEvidence };

/** One status read: the job is still going, or it ended. */
export type ImageJobStatus = { readonly kind: 'waiting' } | ImageJobEnd;

/** A transaction that did not commit is rerun by the Activity's retry or by recovery. */
export class ImageJobUnacknowledged extends Error {
  constructor(what: string) {
    super(`image job: ${what} was not acknowledged`);
    this.name = 'ImageJobUnacknowledged';
  }
}

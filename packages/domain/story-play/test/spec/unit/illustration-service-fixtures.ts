// Fakes of what the illustration services take: access, the image job's records, the host behind a
// real host client, and the package's real repository over a scripted database.
import type { Db, Tx } from '@offscreen/db';
import { createModelExecutionServices } from '@offscreen/model-execution';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { FakeUsage } from '@offscreen/usage/testing';
import { IllustrationRepository } from '../../../src/illustrations/illustration.repository.js';
import { IllustrationService } from '../../../src/illustrations/illustration.service.js';
import { SpendingService } from '../../../src/spending/spending.service.js';
import { Refused } from '../../../src/story/story-play.errors.js';
import { StoryHostClient } from '../../../src/story/story-host.client.js';
import { JOB, NOW, storyUsage } from './illustration-fixtures.js';

export const QUOTE = 40_000n;

export interface AccessOptions {
  readonly mayRead?: boolean;
  readonly mayPlay?: boolean;
  /** False: the story is missing or the actor may not play it. */
  readonly playable?: boolean;
}

export function fakeAccess(db: Db, options: AccessOptions = {}) {
  const locked: string[] = [];
  return {
    locked,
    inTransaction: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
    lockStory: (_tx: Tx, storyId: string) => {
      locked.push(storyId);
      return Promise.resolve(undefined);
    },
    lockForPlay: () =>
      options.playable === false
        ? Promise.reject(new Refused({ refused: 'not_found' }))
        : Promise.resolve(),
    mayRead: () => Promise.resolve(options.mayRead ?? true),
    mayPlay: () => Promise.resolve(options.mayPlay ?? true),
  };
}

export const recordsOver = (db: Db) =>
  new IllustrationRepository(db, () => NOW);

export interface JobsOptions {
  /** False: the composition offers no illustration. */
  readonly offered?: boolean;
  readonly pending?: { jobId: string; subject: string }[];
  readonly image?: 'not_found' | { bytes: Uint8Array; contentType: string };
}

export function fakeJobs(options: JobsOptions = {}) {
  const opened: unknown[] = [];
  const queued: (readonly string[])[] = [];
  const listed: unknown[][] = [];
  const read: string[] = [];
  return {
    opened,
    queued,
    listed,
    read: (jobId: string) => {
      read.push(jobId);
      return Promise.resolve(options.image ?? 'not_found');
    },
    reads: read,
    quote: (route: string) =>
      route === 'scripted' && options.offered !== false
        ? {
            quoteMicrousd: QUOTE,
            allocation: {
              source: 'image',
              provider: 'scripted',
              item: 'scripted/image',
              maxMicrousd: QUOTE,
            } as const,
          }
        : undefined,
    open: (_tx: Tx, job: unknown) => {
      opened.push(job);
      return Promise.resolve(JOB);
    },
    listPending: (consumer: string, limit: number) => {
      listed.push([consumer, limit]);
      return Promise.resolve(options.pending ?? []);
    },
    queueDisposals: (_tx: Tx, jobIds: readonly string[]) => {
      queued.push(jobIds);
      return Promise.resolve();
    },
  };
}

export interface HostOptions {
  readonly start?: (illustrationId: string) => Promise<void>;
  readonly notify?: (storyId: string) => void | Promise<void>;
  /** False: the host starts no illustration. */
  readonly starts?: boolean;
}

export function hostOver(options: HostOptions = {}) {
  const started: string[] = [];
  const notified: string[] = [];
  const client = new StoryHostClient(
    {
      startAttempt: () => Promise.resolve(),
      notify: async (storyId) => {
        notified.push(storyId);
        await options.notify?.(storyId);
      },
      ...(options.starts !== false && {
        startIllustration: async ({ illustrationId, jobId }) => {
          started.push(`${illustrationId} ${jobId}`);
          await options.start?.(illustrationId);
        },
      }),
    },
    [],
  );
  return { client, started, notified };
}

export interface ServiceOptions {
  readonly access?: AccessOptions;
  readonly jobs?: JobsOptions;
  readonly host?: HostOptions;
  readonly usage?: FakeUsage | undefined;
}

export function serviceOver(db: Db, options: ServiceOptions = {}) {
  const usage = options.usage ?? storyUsage();
  const access = fakeAccess(db, options.access);
  const jobs = fakeJobs(options.jobs);
  const host = hostOver(options.host);
  const spending = new SpendingService(
    db,
    usage.services,
    createModelExecutionServices({
      db,
      usage: usage.services,
      clock: () => NOW,
    }),
    access,
  );
  const service = new IllustrationService(
    access,
    recordsOver(db),
    createTextStore(),
    spending,
    jobs,
    host.client,
  );
  return { service, usage, access, jobs, host };
}

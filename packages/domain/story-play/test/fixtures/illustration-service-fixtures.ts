// Fakes of what the illustration services take: access, the image job's records, the host behind a
// real host client, and the package's real repository over a scripted database.
import type { Db, Tx } from '@offscreen/db';
import { IllustrationPassageRepository } from '../../src/illustrations/illustration-passage.repository.js';
import { IllustrationRepository } from '../../src/illustrations/passage-illustration/illustration.repository.js';
import { StorySettingRepository } from '../../src/story/story-setting.repository.js';
import type { StoryAccessService } from '../../src/story/story-access.service.js';
import { Refused } from '../../src/story/story-play.errors.js';
import { StoryHostClient } from '../../src/story/story-host.client.js';
import { JOB, NOW } from './illustration-fixtures.js';

export const QUOTE = 40_000n;

/** What a story was set up with; only its Story Prompt matters here. */
const CAPTURE: Awaited<ReturnType<StoryAccessService['readConfiguration']>> = {
  storyId: '',
  libraryId: 'library',
  configurationRevision: 1,
  direction: 'A wood in autumn.',
  storytellerPrompt: null,
  profile: {
    profileId: 'profile',
    revisionId: 'revision',
    revision: 1,
    body: 'Write plainly.',
    skillVersionIds: [],
  },
  references: [],
};

export interface AccessOptions {
  readonly mayRead?: boolean;
  readonly mayPlay?: boolean;
  /** False: the story is missing or the actor may not play it. */
  readonly playable?: boolean;
}

export function fakeAccess(db: Db, options: AccessOptions = {}) {
  const locked: string[] = [];
  const revisionsRead: (number | undefined)[] = [];
  return {
    locked,
    revisionsRead,
    readConfiguration: (_tx: Tx, storyId: string, revision?: number) => {
      revisionsRead.push(revision);
      return Promise.resolve({ ...CAPTURE, storyId });
    },
    inTransaction: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
    inSnapshot: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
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
    readMode: (tx: Tx, storyId: string) =>
      new StorySettingRepository().readMode(tx, storyId),
  };
}

export const recordsOver = (db: Db) =>
  new IllustrationRepository(db, () => NOW);

export const passagesOver = () => new IllustrationPassageRepository();

export interface JobsOptions {
  /** False: the composition offers no illustration. */
  readonly offered?: boolean;
  readonly pending?: { jobId: string; subject: string }[];
  readonly image?:
    'not_found' | 'unavailable' | { bytes: Uint8Array; contentType: string };
}

export function fakeJobs(options: JobsOptions = {}) {
  const opened: unknown[] = [];
  const queued: (readonly string[])[] = [];
  const restarts: unknown[][] = [];
  const read: string[] = [];
  return {
    opened,
    queued,
    restarts,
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
    startPending: async (
      consumer: string,
      pass: { readonly rows: number; readonly signal: AbortSignal },
      start: (job: { jobId: string; subject: string }) => Promise<void>,
    ) => {
      restarts.push([consumer, pass.rows, pass.signal]);
      for (const job of options.pending ?? []) {
        await start(job);
      }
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

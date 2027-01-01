// The changes of money of one story, made so that two of them are under way at once, with Usage's one
// lock switched off (USG-320): what would be a deadlock without it is one here. Each change is made
// ready first; running it is one finance transaction.
import { createFinanceByPayersAlone } from '@offscreen/usage/testing';
import { sql } from 'drizzle-orm';
import { setTimeout as pause } from 'node:timers/promises';
import { createStoryPlay } from '../../src/story-play.module.js';
import { createStoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import { deferred } from './deferred.js';
import { submitting } from './harness.js';
import type { Fault, Harness, Participant } from './harness.js';
import { offerPictures } from './illustration-offers.js';
import { partsOf } from './parts.js';
import { isRefusal } from './target.js';

export type ChangeName =
  | 'choice'
  | 'binding'
  | 'model call'
  | 'publication'
  | 'failure'
  | 'picture'
  | 'erasure';

/** A change of a payer that is ready to run. */
type Run = () => Promise<unknown>;

/** How far the story's attempt has come: admitted, with a call sent and not settled, or sealed. */
type Progress = 'admitted' | 'calling' | 'sealed';

/** What a change needs of the story's attempt; a choice and a picture need none. */
const PROGRESS: Readonly<Partial<Record<ChangeName, Progress>>> = {
  binding: 'admitted',
  'model call': 'calling',
  publication: 'sealed',
  failure: 'calling',
  erasure: 'admitted',
};

const STOPS: Readonly<Record<Exclude<Progress, 'admitted'>, Fault>> = {
  calling: { at: 'after_send', call: 1 },
  sealed: { at: 'after_seal' },
};

const NAMES: readonly ChangeName[] = [
  'choice',
  'binding',
  'model call',
  'publication',
  'failure',
  'picture',
  'erasure',
];

/** A change, and one that begins while it is under way. */
export interface Pair {
  readonly first: ChangeName;
  readonly next: ChangeName;
}

const PAIRS: readonly Pair[] = NAMES.flatMap((first) =>
  NAMES.map((next) => ({ first, next })),
);

/** Two changes of one attempt, so of one payer: a story has one unfinished attempt. */
export const PAIRS_OF_ONE_ATTEMPT = PAIRS.filter(
  ({ first, next }) => isOfAttempt(first) && isOfAttempt(next),
);

/** Every other pair: one payer may make both, or two payers one each. */
export const OTHER_PAIRS = PAIRS.filter(
  (pair) => !PAIRS_OF_ONE_ATTEMPT.includes(pair),
);

/** Whether the change is one of an attempt, whose payer is who admitted it. */
function isOfAttempt(name: ChangeName): boolean {
  return PROGRESS[name] !== undefined && name !== 'erasure';
}

/** A story of `owner` at passage 1, which `member` may play too. */
export async function shareStory(h: Harness) {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  await offerPictures(h, storyId);
  const member = await h.addMember(storyId, owner, ['read', 'play']);
  return { storyId, owner, member };
}

/** The story's changes, as the product makes them, over a transaction that locks payers alone. */
export class MeetingChanges {
  /** How each finance transaction of a change ended. */
  readonly ends: string[] = [];
  private readonly config: Harness['internals']['config'];

  constructor(
    private readonly h: Harness,
    private readonly storyId: string,
  ) {
    const alone = createFinanceByPayersAlone();
    const finance: typeof alone = {
      financeTransaction: async (...asked) => {
        const result = await alone.financeTransaction(...asked);
        this.ends.push(result.kind === 'refused' ? result.code : result.kind);
        return result;
      },
    };
    const { config } = h.internals;
    this.config = { ...config, usage: { ...config.usage, finance } };
  }

  /** Brings the story's attempt, chosen by `payer`, as far as the first of the changes needs it. */
  async prepareAttempt(
    payer: Participant,
    changes: readonly ChangeName[],
  ): Promise<void> {
    const needed = [
      ...changes.filter(isOfAttempt),
      ...changes.filter((name) => name === 'erasure' && changes.length > 1),
    ];
    const progress = needed.flatMap((name) => PROGRESS[name] ?? [])[0];
    const opens = changes.includes('choice') && !changes.some(isOfAttempt);
    if (progress === undefined || opens) {
      return;
    }
    await this.h.play.choose(payer, this.choice);
    if (progress !== 'admitted') {
      await this.h.runAttempt(
        this.lastAttempt(),
        this.h.storyteller(submitting({})),
        STOPS[progress],
      );
    }
  }

  /** The change, ready to run; `offer` is the picture that it may be about. */
  async prepare(
    name: ChangeName,
    payer: Participant,
    offer: 1 | 2,
  ): Promise<Run> {
    const attemptId = this.lastAttempt();
    const executionRef = `execution-${attemptId}`;
    const { attempts, publication } = partsOf(this.config);
    const { commands, erasure } = createStoryPlay(this.config);
    switch (name) {
      case 'choice':
        return () => commands.choose({ userId: payer.userId }, this.choice);
      case 'binding':
        return () =>
          attempts.begin({ attemptId, executionRef }, () => undefined);
      case 'model call':
        return async () =>
          attempts.settleLostCalls({
            operationId: await this.findOperation(attemptId),
            id: attemptId,
            storyId: this.storyId,
            executionRef,
          });
      case 'publication':
        return () => publication.publish(attemptId, executionRef);
      case 'failure':
        return async () =>
          attempts.fail(
            {
              attemptId,
              operationId: await this.findOperation(attemptId),
              executionRef,
            },
            'deadline',
          );
      case 'picture':
        return await this.orderPicture(payer, offer);
      case 'erasure':
        return () => erasure.erase(this.storyId);
    }
  }

  private get choice() {
    return { storyId: this.storyId, passage: 1, option: 0 };
  }

  private lastAttempt(): string {
    const id = this.h.started.at(-1);
    if (id === undefined) {
      throw new Error('no attempt was started');
    }
    return id;
  }

  private async findOperation(attemptId: string): Promise<string> {
    const [row] = await this.h.rows<{ operation_id: string }>(
      'select operation_id from story_attempt where id = $1',
      [attemptId],
    );
    if (row === undefined) {
      throw new Error('the attempt is missing');
    }
    return row.operation_id;
  }

  /** The delivery of a picture that the payer asked for and that is made already. */
  private async orderPicture(payer: Participant, offer: 1 | 2): Promise<Run> {
    const asked = await this.h.play.requestPicture(payer, {
      storyId: this.storyId,
      passage: 1,
      offer,
      lastAttempt: null,
    });
    const { imageJobs } = createStoryPlayWorkerServices(this.config, {});
    if (isRefusal(asked) || imageJobs === undefined) {
      throw new Error('the picture was not asked for');
    }
    const [row] = await this.h.rows<{ job_id: string }>(
      'select job_id from story_illustration where id = $1',
      [asked.illustrationId],
    );
    const jobId = row?.job_id ?? '';
    const { signal } = new AbortController();
    await imageJobs.submission.order(jobId, signal);
    return () =>
      imageJobs.completion.finish(jobId, { kind: 'completed' }, signal);
  }
}

/**
 * Lets both changes of a story of its own meet halfway, the second one made by another member where
 * two pay, and tells how each transaction and each change ended.
 */
export async function meet(
  h: Harness,
  { first, next }: Pair,
  payers: 'one payer' | 'two payers',
) {
  const { storyId, owner, member } = await shareStory(h);
  const other = payers === 'one payer' ? owner : member;
  const changes = new MeetingChanges(h, storyId);
  await changes.prepareAttempt(isOfAttempt(next) ? other : owner, [
    first,
    next,
  ]);
  const one = await changes.prepare(first, owner, 1);
  const two = await changes.prepare(next, other, 2);
  changes.ends.length = 0;
  const settled = await meetHalfway(h, one, two);
  return {
    ends: [...new Set(changes.ends)],
    thrown: settled.flatMap((end) =>
      end.status === 'rejected' ? [String(end.reason)] : [],
    ),
  };
}

/**
 * Runs both changes so that each has its first locks when the other goes on. Nothing of Usage can be
 * written at first: `first` stops there with its payer, its story and its attempt locked, or ends.
 * Then `next` comes as far as it can, and both go on.
 */
export async function meetHalfway(h: Harness, first: Run, next: Run) {
  const release = await holdUsageWrites(h);
  const running: Promise<unknown>[] = [];
  try {
    running.push(first());
    await untilBlockedOrEnded(h, running);
    running.push(next());
    await untilBlockedOrEnded(h, running);
  } finally {
    await release();
  }
  return await Promise.allSettled(running);
}

/** Lets no session write an operation or an attempt of Usage until the returned call. */
async function holdUsageWrites(h: Harness): Promise<() => Promise<void>> {
  const held = deferred();
  const over = deferred();
  const done = h.db.transaction(async (tx) => {
    await tx.execute(sql`
      LOCK TABLE usage_operation,
      usage_attempt IN SHARE MODE
    `);
    held.resolve(undefined);
    await over.promise;
  });
  await Promise.race([held.promise, done]);
  return async () => {
    over.resolve(undefined);
    await done;
  };
}

/** Until each change that is `running` waits for a lock or has ended. */
async function untilBlockedOrEnded(
  h: Harness,
  running: readonly Promise<unknown>[],
): Promise<void> {
  let ended = 0;
  const all = running.map(async (change) => {
    await Promise.allSettled([change]);
    ended += 1;
  });
  for (let look = 0; look < 500; look += 1) {
    // A lock that is not granted is seen by every login; what a session waits for is not.
    const [row] = await h.rows<{ waiting: number }>(`
      SELECT
        count(DISTINCT held.pid)::int AS waiting
      FROM
        pg_locks AS held
        INNER JOIN pg_stat_activity AS session ON session.pid = held.pid
      WHERE
        session.datname = current_database()
        AND NOT held.granted
    `);
    if ((row?.waiting ?? 0) + ended >= running.length) {
      return;
    }
    await Promise.race([Promise.all(all), pause(5)]);
  }
  throw new Error('a change neither ended nor waited for a lock');
}

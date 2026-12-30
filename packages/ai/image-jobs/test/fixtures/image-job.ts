// Shared fixtures of the image job unit tests: a scripted database that answers each statement
// from the rows of the image job tables, Usage's fake holding the job's operation, the job's record
// and its dependencies. Statements are asserted by what they write, never by their exact text.
import { getTableColumns, type Table } from 'drizzle-orm';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import { fakeUsage, type SeededAttempt } from '@offscreen/usage/testing';
import { createImageGenerator, type ImageGenerator } from '@offscreen/images';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import type {
  Admission,
  ImageJobConsumer,
  ImageJobOutcome,
  ImageJobRow,
} from '../../src/image-job.types.js';
import {
  createImageJobRecordServices,
  createImageJobServices,
  createStoredImageServices,
} from '../../src/index.js';
import type { Db } from '@offscreen/db';
import { modelImageJob } from '../../src/db/tables/index.js';
import { setOf } from './statements.js';

export const SUBJECT = '00000000-0000-4000-8000-000000000001';
export const JOB = '00000000-0000-4000-8000-000000000002';
export const OPERATION = '00000000-0000-4000-8000-000000000003';
export const ATTEMPT = '00000000-0000-4000-8000-000000000004';
export const NOW = new Date('2026-06-01T12:00:00.000Z');

type Tables = Record<string, readonly Record<string, unknown>[]>;
/** A statement answered from `rows` only when it carries the values that find them. */
const on = (
  statement: ExpectedStatement['statement'],
  values: readonly unknown[],
  rows: Tables[string] = [],
): ExpectedStatement => ({ statement, values, answer: storedRows(rows) });

/** The job's own reads and writes: each names the job, and a move also the state it leaves. */
function jobStatements(tables: Tables): ExpectedStatement[] {
  const jobs = tables.model_image_job;
  const disposal = 'where "model_image_job_disposal"."id" = $';
  return [
    on('from "model_image_job" where "model_image_job"."id" = $1', [JOB], jobs),
    on('insert into "model_image_job"', [OPERATION]),
    // The one move that sends: only a job nobody sent before.
    on(
      /^update "model_image_job" set "submission" = \$1, "updated_at"/,
      [JOB, 'pending', 'unsent'],
      jobs,
    ),
    on(
      /^update "model_image_job" set (?:"state"|"submission" = \$1, "request_id").*"model_image_job"."state" = \$/,
      [JOB, 'pending'],
      jobs,
    ),
    on(/^update "model_image_job" set "request_id" .*"request_id" is null/, [
      JOB,
    ]),
    on('insert into "model_image_job_disposal"', []),
    on(
      `update "model_image_job_disposal" set "attempted_at" = clock_timestamp() ${disposal}1`,
      [JOB],
      tables.model_image_job_disposal,
    ),
    on(
      `update "model_image_job_disposal" set "attempted_at" = $1 ${disposal}2`,
      [JOB],
    ),
    on(
      'delete from "model_image_job_disposal" where ("model_image_job_disposal"."id" = $1 and',
      [JOB],
    ),
  ];
}

/**
 * A scripted database over the given table rows; a table not given is empty. `extra` answers
 * first. What a job reaches differs by case, so these statements are optional; one that lost the
 * identity that finds its rows, or is not here, is refused.
 */
export function serverOf(
  tables: Tables,
  extra: readonly ExpectedStatement[] = [],
) {
  return scriptedDatabase([
    ...extra,
    ...jobStatements(tables).map((statement) => ({
      ...statement,
      optional: true,
    })),
  ]);
}

type Values = Record<string, unknown>;

/** A statement that reads the rows of a table by something else than their identity. */
export const listing = (
  statement: ExpectedStatement['statement'],
  values: readonly unknown[],
  rows: readonly Values[],
): ExpectedStatement => ({ statement, values, answer: storedRows(rows) });

/** A full table row keyed by database column name; columns not given are null. */
export const rowOf = (table: Table, values: Values): Values =>
  storedRow(table, values);

/** The rows of a job that is recorded. */
export const RECORDED: Tables = {
  model_image_job: [rowOf(modelImageJob, { id: JOB })],
};

/**
 * Usage holding the job's operation with its one attempt, authorized unless `over` says otherwise;
 * `none` when nothing is reserved yet.
 */
export function jobUsage(
  over: Partial<SeededAttempt> | 'none' = {},
  others: readonly (Pick<SeededAttempt, 'attemptKey' | 'state'> &
    Pick<SeededAttempt, 'attemptId'>)[] = [],
  quoteMicrousd = 40_000n,
) {
  const item = 'fal-ai/scripted-image';
  const route = { source: 'image', provider: 'scripted', item };
  return fakeUsage({
    operations: [
      {
        operationId: OPERATION,
        execution: `image-job/${JOB}`,
        maxAttempts: 1 + others.length,
        allocations: [
          {
            ...route,
            capMicrousd: quoteMicrousd + 1_000n * BigInt(others.length),
          },
        ],
        attempts:
          over === 'none'
            ? []
            : [
                {
                  ...route,
                  attemptId: ATTEMPT,
                  attemptKey: `image-job:${JOB}`,
                  state: 'authorized',
                  amountMicrousd: quoteMicrousd,
                  ...over,
                },
                ...others.map((other) => ({
                  ...route,
                  amountMicrousd: 1_000n,
                  ...other,
                })),
              ],
      },
    ],
    newId: () => ATTEMPT,
  });
}

type JobUsage = ReturnType<typeof jobUsage>;

/** The state of the job's attempt in Usage now. */
export const attemptState = (usage: JobUsage) =>
  usage.operation(OPERATION)?.attempts[0]?.state;

/** How the job's operation was closed, or null while it is open. */
export const closedAs = (usage: JobUsage) =>
  usage.operation(OPERATION)?.outcome;

/** What a possibly submitted job costs when the provider states nothing: its quote, for good. */
export const AT_QUOTE = {
  costUsd: '0.040000000000',
  basis: 'estimated',
  effectId: null,
} as const;

/** The costs reported for the attempt, in order. */
export const reportsOf = (usage: JobUsage) =>
  usage.inputsOf('settleAttempt').map(({ outcome }) => outcome);

export const writes = (
  statements: readonly Statement[],
  verb: string,
  table: string,
) => statements.filter((s) => s.text.startsWith(`${verb} "${table}"`));

export const jobOf = (overrides: Partial<ImageJobRow> = {}): ImageJobRow => ({
  id: JOB,
  operationId: OPERATION,
  consumer: 'tests',
  subject: SUBJECT,
  route: 'scripted',
  state: 'pending',
  submission: 'unsent',
  failure: null,
  requestId: null,
  deadline: new Date(NOW.getTime() + 600_000).toISOString(),
  requestedWidth: null,
  requestedHeight: null,
  contentType: null,
  width: null,
  height: null,
  byteSize: null,
  imageSha256: null,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  ...overrides,
});

type Script = Extract<
  Parameters<typeof createImageGenerator>[0],
  { kind: 'scripted' }
>['script'];

/** The scripted generator: instant by default, so a job is complete as soon as it is accepted. */
export const generatorWith = (
  script: Partial<Script> = {},
  clock?: () => number,
): ImageGenerator =>
  createImageGenerator({
    kind: 'scripted',
    model: 'fal-ai/scripted-image',
    unitPriceMicrousd: 40_000,
    script: {
      submit: 'accept',
      result: 'success',
      image: 'valid',
      delayMs: 0,
      costUsd: '0.04',
      ...script,
    },
    ...(clock && { clock }),
  });

/** The same generator with some operations replaced; its methods are its class's, so each is delegated. */
export const delegatingTo = (
  generator: ImageGenerator,
  replaced: Partial<ImageGenerator>,
): ImageGenerator => ({
  supplier: generator.supplier,
  model: generator.model,
  prepare: (request) => generator.prepare(request),
  submit: (job, options) => generator.submit(job, options),
  status: (requestId, options) => generator.status(requestId, options),
  result: (requestId, options) => generator.result(requestId, options),
  cancel: (requestId, options) => generator.cancel(requestId, options),
  dispose: (requestId, options) => generator.dispose(requestId, options),
  acquire: (image, expected, options) =>
    generator.acquire(image, expected, options),
  ...replaced,
});

/** What the consumer was asked and told, in order. */
export interface Calls {
  readonly log: string[];
  readonly outcomes: ImageJobOutcome[];
  readonly notified: string[];
}

export interface ConsumerOptions {
  /** The answer of each `admit` call in turn; the last one repeats. */
  readonly admit?: readonly Admission[];
  readonly prompt?: string | undefined;
}

/** A consumer that records every call it gets. */
export function consumerOf(options: ConsumerOptions = {}): {
  consumer: ImageJobConsumer;
  calls: Calls;
} {
  const calls: Calls = { log: [], outcomes: [], notified: [] };
  const answers = options.admit ?? ['continue'];
  let asked = 0;
  const prompt = 'prompt' in options ? options.prompt : 'a prompt';
  const consumer: ImageJobConsumer = {
    lock: () => {
      calls.log.push('lock');
      return Promise.resolve();
    },
    admit: () => {
      calls.log.push('admit');
      const answer = answers[Math.min(asked, answers.length - 1)] ?? 'continue';
      asked += 1;
      return Promise.resolve(answer);
    },
    prompt: () => Promise.resolve(prompt),
    finish: (_tx, _subject, outcome) => {
      calls.log.push('finish');
      calls.outcomes.push(outcome);
      return Promise.resolve();
    },
    notify: (subject) => {
      calls.notified.push(subject);
    },
  };
  return { consumer, calls };
}

export function depsOf(
  db: Db,
  generator: ImageGenerator | undefined,
  options: ConsumerOptions & {
    consumer?: ImageJobConsumer;
    usage?: ReturnType<typeof jobUsage>;
  } = {},
) {
  const storage = new MemoryObjectStorage();
  const { consumer, calls } = consumerOf(options);
  const funded = options.usage ?? jobUsage();
  return {
    db,
    usage: funded.services,
    /** The Usage these deps reach, to ask what it holds and was asked. */
    funded,
    clock: () => NOW,
    generators: generator ? { scripted: generator } : {},
    storage,
    consumer: options.consumer ?? consumer,
    calls,
  };
}

/** The signal an Activity would give its call. */
export const signal = (): AbortSignal => new AbortController().signal;

/** The request id of an accepted job, as the provider would have given it. */
export async function requestIdOf(generator: ImageGenerator): Promise<string> {
  const outcome = await generator.submit(
    generator.prepare({ prompt: 'a prompt', width: 1024, height: 768 }),
    { permit: () => true },
  );
  if (outcome.kind !== 'accepted') {
    throw new Error('the scripted generator did not accept the job');
  }
  return outcome.requestId;
}

/** The update that failed the job. */
export const failedWrite = (statements: readonly Statement[]) =>
  statements.find(
    (s) =>
      s.text.startsWith('update "model_image_job"') &&
      setOf(s).state === 'failed',
  );

export type JobDeps = ReturnType<typeof depsOf>;

/** The services of the job's steps, composed from one test's dependencies. */
export const stepsOf = (deps: JobDeps) => createImageJobServices(deps);

export const storedOf = (deps: JobDeps) => createStoredImageServices(deps);

/** A consumer's record service over the scripted database. */
export const recordsOf = (db: Db) =>
  createImageJobRecordServices({ db, clock: () => NOW }).imageJobs;

/** The database row of a job record. */
export const storedJob = (row: ImageJobRow): Values =>
  rowOf(
    modelImageJob,
    Object.fromEntries(
      Object.entries(getTableColumns(modelImageJob)).map(([key, column]) => [
        column.name,
        Reflect.get(row, key) as unknown,
      ]),
    ),
  );

/** Answers the read of the job's record with this row, before the tables do. */
export const found = (row: ImageJobRow): ExpectedStatement =>
  listing(
    'from "model_image_job" where "model_image_job"."id" = $1',
    [JOB],
    [storedJob(row)],
  );

/** The statements that write; reading the job's record is not one. */
export const written = (statements: readonly Statement[]) =>
  statements.filter((s) => !/^\s*select/i.test(s.text));

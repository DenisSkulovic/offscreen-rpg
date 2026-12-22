// Shared fixtures of the image job unit tests: a scripted database that answers each statement
// from per-table rows (as the Usage and image job tables would hold them), the job's record and
// its dependencies. Statements are asserted by what they write, never by their exact text.
import type { Table } from 'drizzle-orm';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '@offscreen/usage/db';
import { createImageGenerator, type ImageGenerator } from '@offscreen/images';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import type {
  Admission,
  ImageJobConsumer,
  ImageJobDeps,
  ImageJobOutcome,
  ImageJobRow,
} from '../../src/image-job/types.js';
import { modelImageJob } from '../../src/db/tables.js';

export const SUBJECT = '00000000-0000-4000-8000-000000000001';
export const JOB = '00000000-0000-4000-8000-000000000002';
export const OPERATION = '00000000-0000-4000-8000-000000000003';
export const ATTEMPT = '00000000-0000-4000-8000-000000000004';
export const PAYER = '00000000-0000-4000-8000-000000000009';
export const NOW = new Date('2026-06-01T12:00:00.000Z');

export type Tables = Record<string, readonly Record<string, unknown>[]>;
/** A statement answered from `rows` only when it carries the values that find them. */
const on = (
  statement: ExpectedStatement['statement'],
  values: readonly unknown[],
  rows: Tables[string] = [],
): ExpectedStatement => ({ statement, values, answer: storedRows(rows) });

/** Usage's reads and writes for one job: each names its operation, attempt, route or payer. */
function usageStatements(tables: Tables): ExpectedStatement[] {
  const attempts = tables.usage_attempt;
  const route = ['image', 'scripted', 'fal-ai/scripted-image'];
  return [
    { statement: 'lock_timeout', answer: [{ previous: '0' }] },
    { statement: 'pg_advisory_xact_lock' },
    {
      statement: 'select coalesce(sum(',
      values: [OPERATION],
      answer: [{ total: '0' }],
    },
    on(
      'from "usage_operation" where "usage_operation"."id" = $1',
      [OPERATION],
      tables.usage_operation,
    ),
    on(
      /^update "usage_operation" set .* where "usage_operation"."id" = \$/,
      [OPERATION],
      tables.usage_operation,
    ),
    // No other attempt has the provider's identity.
    on('from "usage_attempt" where ("usage_attempt"."provider" = $1 and', [
      'scripted',
      ATTEMPT,
    ]),
    on(
      'from "usage_attempt" where "usage_attempt"."id" = $1',
      [ATTEMPT],
      attempts,
    ),
    on(
      'from "usage_attempt" where "usage_attempt"."operation_id" = $1',
      [OPERATION],
      attempts,
    ),
    on(
      'from "usage_attempt" where ("usage_attempt"."operation_id" = $1 and "usage_attempt"."attempt_key" = $2)',
      [OPERATION, `image-job:${JOB}`],
      attempts,
    ),
    on('insert into "usage_attempt"', [OPERATION], attempts),
    {
      // A moved attempt is read in its new state afterwards.
      statement:
        /^update "usage_attempt" set .* where "usage_attempt"."id" = \$/,
      values: [ATTEMPT],
      answer: (statement) => {
        if (statement.text.startsWith('update "usage_attempt" set "state"')) {
          for (const attempt of attempts ?? []) {
            Object.assign(attempt, { state: statement.values[0] });
          }
        }
        return storedRows(attempts ?? [])(statement);
      },
    },
    {
      // Closing releases what is only reserved, and nothing else.
      statement:
        /^update "usage_attempt" set .* where \("usage_attempt"."operation_id" = \$\d+ and "usage_attempt"."state" = \$/,
      values: [OPERATION, 'reserved'],
      answer: (statement) =>
        storedRows(
          (attempts ?? []).filter((attempt) => attempt.state === 'reserved'),
        )(statement),
    },
    on(
      'from "usage_allocation" where "usage_allocation"."operation_id" = $1',
      [OPERATION],
      tables.usage_allocation,
    ),
    on(
      'from "usage_allocation" where ("usage_allocation"."operation_id" = $1 and',
      [OPERATION, ...route],
      tables.usage_allocation,
    ),
    on(
      /^update "usage_allocation" set .* where \("usage_allocation"."operation_id" = \$/,
      [OPERATION, ...route],
      tables.usage_allocation,
    ),
    on(
      'from "usage_flag" where ("usage_flag"."attempt_id" = $1',
      [ATTEMPT],
      tables.usage_flag,
    ),
    on(
      'from "usage_flag" inner join "usage_attempt"',
      [OPERATION],
      tables.usage_flag,
    ),
    on('insert into "usage_flag"', [ATTEMPT]),
    on(/^update "usage_flag" set .*"usage_flag"."attempt_id" = \$/, [ATTEMPT]),
    on('from "usage_settlement" inner join "usage_attempt"', [OPERATION]),
    on('from "usage_settlement" where "usage_settlement"."attempt_id" = $1', [
      ATTEMPT,
    ]),
    on('insert into "usage_settlement"', [ATTEMPT]),
    on(
      'from "usage_account" where "usage_account"."id" = $1',
      [PAYER],
      tables.usage_account,
    ),
    on(
      'from "usage_freeze_change" where "usage_freeze_change"."account_id" is null order by',
      [],
    ),
    on(
      'from "usage_freeze_change" where "usage_freeze_change"."account_id" = $1 order by',
      [PAYER],
      tables.usage_freeze_change,
    ),
  ];
}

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
    on('insert into "model_image_job_disposal"', ['scripted']),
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
  const shared = [...usageStatements(tables), ...jobStatements(tables)];
  return scriptedDatabase([
    ...extra,
    ...shared.map((statement) => ({ ...statement, optional: true })),
  ]);
}

type Values = Record<string, unknown>;

/** Usage's own computed column of an operation: whether its deadline passed. */
const EXPIRED = '"deadline" <= now()';

/** A statement that reads the rows of a table by something else than their identity. */
export const listing = (
  statement: string,
  values: readonly unknown[],
  rows: readonly Values[],
): ExpectedStatement => ({ statement, values, answer: storedRows(rows) });

/** A full table row keyed by database column name; columns not given are null. */
export const rowOf = (table: Table, values: Values): Values =>
  storedRow(table, values);

/** One job's Usage state: an operation with one attempt in `state`, under one allocation. */
export function usageTables(
  state: 'reserved' | 'authorized' = 'authorized',
  generator?: ImageGenerator,
): Tables {
  const model = generator?.model ?? 'fal-ai/scripted-image';
  return {
    usage_operation: [
      {
        [EXPIRED]: false,
        ...rowOf(usageOperation, {
          id: OPERATION,
          execution: `image-job/${JOB}`,
          mode: 'scripted',
          cap_microusd: '40000',
          max_attempts: 1,
          attempt_count: 1,
          deadline: '2030-01-01T00:00:00Z',
          opened_at: '2026-01-01T00:00:00Z',
          opened_day: '2026-01-01',
        }),
      },
    ],
    usage_attempt: [
      rowOf(usageAttempt, {
        id: ATTEMPT,
        operation_id: OPERATION,
        attempt_key: `image-job:${JOB}`,
        state,
        amount_microusd: '40000',
        source: 'image',
        provider: 'scripted',
        item: model,
        created_at: '2026-01-01T00:00:00Z',
      }),
    ],
    usage_allocation: [
      rowOf(usageAllocation, {
        operation_id: OPERATION,
        source: 'image',
        provider: 'scripted',
        item: model,
        cap_microusd: '40000',
        settled_microusd: '0',
        reserved_microusd: '40000',
      }),
    ],
    model_image_job: [rowOf(modelImageJob, { id: JOB })],
  };
}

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
  db: ImageJobDeps['db'],
  generator: ImageGenerator | undefined,
  options: ConsumerOptions & { consumer?: ImageJobConsumer } = {},
): ImageJobDeps & { storage: MemoryObjectStorage; calls: Calls } {
  const storage = new MemoryObjectStorage();
  const { consumer, calls } = consumerOf(options);
  return {
    db,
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

/** The columns an update statement sets, by name. */
export function setOf(
  statement: Statement | undefined,
): Record<string, unknown> {
  const set = /^update "[a-z_]+" set (.*?)(?: where | returning |$)/su.exec(
    statement?.text ?? '',
  )?.[1];
  return Object.fromEntries(
    [...(set ?? '').matchAll(/"([a-z_]+)" = \$(\d+)/gu)].map(
      ([, name, n]): [string, unknown] => {
        const value: unknown = statement?.values[Number(n) - 1];
        return [name ?? '', value];
      },
    ),
  );
}

/** The update that failed the job. */
export const failedWrite = (statements: readonly Statement[]) =>
  statements.find(
    (s) =>
      s.text.startsWith('update "model_image_job"') &&
      setOf(s).state === 'failed',
  );

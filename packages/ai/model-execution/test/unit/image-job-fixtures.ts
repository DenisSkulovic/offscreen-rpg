// Shared fixtures of the illustration unit tests: a scripted database that answers each statement
// from per-table rows (as the Usage and Story Play tables would hold them), the job's record and
// its dependencies. Statements are asserted by what they write, never by their exact text.
import { getTableColumns, type Table } from 'drizzle-orm';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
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
export const NOW = new Date('2026-06-01T12:00:00.000Z');

export type Tables = Record<string, readonly Record<string, unknown>[]>;
export type Extra = (
  statement: Statement,
) => readonly Record<string, unknown>[] | undefined;

/** The database column names a statement's select or returning list asks for, in order. */
function columnsOf(list: string): string[] {
  return list
    .split(', ')
    .map((item) =>
      item.includes('<= now()')
        ? 'expired'
        : ([...item.matchAll(/"([^"]+)"/gu)].at(-1)?.[1] ?? ''),
    );
}

function listOf(text: string): string | undefined {
  const returning = / returning (.+)$/u.exec(text);
  if (returning?.[1] !== undefined) {
    return returning[1];
  }
  return /^select (?:distinct )?(.+?) from /u.exec(text)?.[1];
}

function tableOf(text: string): string | undefined {
  return /^(?:select .*? from|update|insert into|delete from) "([a-z_]+)"/u.exec(
    text,
  )?.[1];
}

/** Rows come back in the order of the statement's column list, as the driver would give them. */
function answer(tables: Tables, text: string) {
  const name = tableOf(text);
  const list = listOf(text);
  if (name === undefined || list === undefined) {
    return [];
  }
  const columns = columnsOf(list);
  return (tables[name] ?? []).map((row) =>
    Object.fromEntries(
      columns.map((column, i) => [`${String(i)}:${column}`, row[column]]),
    ),
  );
}

/** A scripted database over the given table rows; `extra` answers statements the tables cannot. */
export function serverOf(tables: Tables, extra: Extra = () => undefined) {
  return scriptedDatabase((statement) => {
    if (statement.text.includes('lock_timeout')) {
      return [{ previous: '0' }];
    }
    const answered = extra(statement);
    if (answered !== undefined) {
      return answered;
    }
    if (statement.text.includes('coalesce(sum(')) {
      return [{ total: '0' }];
    }
    if (
      statement.text.includes(
        '("usage_attempt"."provider" = $1 and "usage_attempt"."effect_id"',
      )
    ) {
      return [];
    }
    if (statement.text.startsWith('update "usage_attempt" set "state"')) {
      // A moved attempt is read in its new state afterwards, as Usage's own reads would.
      for (const attempt of tables.usage_attempt ?? []) {
        Object.assign(attempt, { state: statement.values[0] });
      }
    }
    return answer(tables, statement.text);
  });
}

type Values = Record<string, unknown>;

/** A full table row keyed by database column name; columns not given are null. */
export function rowOf(table: Table, values: Values): Values {
  const row: Values = { expired: values.expired ?? false };
  for (const column of Object.values(getTableColumns(table))) {
    row[column.name] = values[column.name] ?? null;
  }
  return row;
}

/** One job's Usage state: an operation with one attempt in `state`, under one allocation. */
export function usageTables(
  state: 'reserved' | 'authorized' = 'authorized',
  generator?: ImageGenerator,
): Tables {
  const model = generator?.model ?? 'fal-ai/scripted-image';
  return {
    usage_operation: [
      rowOf(usageOperation, {
        expired: false,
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

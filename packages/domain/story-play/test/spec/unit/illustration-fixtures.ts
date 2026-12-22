// Shared fixtures of the illustration unit tests: a scripted database that answers each statement
// from per-table rows (as the Usage and Story Play tables would hold them) and the story's rows.
// Statements are asserted by what they write, never by their exact text.
import type { Table } from 'drizzle-orm';
import { digestOf, encodeFull } from '@offscreen/text-versioning';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import { story, storyMember } from '@offscreen/stories/db';
import { usageOperation } from '@offscreen/usage/db';
import { storySetting } from '../../../src/db/tables/progression.js';

export const STORY = '00000000-0000-4000-8000-000000000001';
export const ILLUSTRATION = '00000000-0000-4000-8000-000000000002';
export const USER = '00000000-0000-4000-8000-000000000009';
export const ACCOUNT = '00000000-0000-4000-8000-000000000008';
export const JOB = '00000000-0000-4000-8000-0000000000a1';
export const ATTEMPT = '00000000-0000-4000-8000-0000000000b1';
export const OPERATION = '00000000-0000-4000-8000-0000000000b2';
export const PAID = '00000000-0000-4000-8000-0000000000b3';
/** Not 1: a read's own limit of one row must not stand for the passage's number. */
export const PASSAGE = 4;
export const ROUTE = { source: 'story', provider: 'scripted', item: 'model' };
export const NOW = new Date('2026-06-01T12:00:00.000Z');

export type Tables = Record<string, readonly Record<string, unknown>[]>;
export type Extra = readonly ExpectedStatement[];

/** The story's text scope, and what Usage and an erasure issue as raw SQL. */
const BACKGROUND: Extra = [
  { statement: 'lock_timeout', answer: [{ previous: '0' }] },
  { statement: 'pg_advisory_xact_lock' },
  { statement: 'from text_scope where id = $1', values: [STORY] },
  { statement: 'insert into text_scope', values: [STORY] },
  { statement: 'update stored_text set payload = null', values: [STORY] },
  { statement: /^update story_attempt set .*story_id = \$1/, values: [STORY] },
  {
    statement: 'select coalesce(sum(',
    values: [OPERATION],
    answer: [{ total: '0' }],
  },
];

/** A statement answered from `rows` only when it carries the values that find them. */
const on = (
  statement: ExpectedStatement['statement'],
  values: readonly unknown[],
  rows: Tables[string] = [],
): ExpectedStatement => ({ statement, values, answer: storedRows(rows) });

/** The story's own reads and writes: each names its story, member, passage or record. */
function storyStatements(tables: Tables): Extra {
  const illustration = 'from "story_illustration" where';
  const ofPassage =
    '("story_illustration"."story_id" = $1 and "story_illustration"."passage_number" = $2';
  const illustrations = tables.story_illustration;
  return [
    on('from "story" where "story"."id" = $1', [STORY], tables.story),
    on(
      'from "story_member" where ("story_member"."story_id" = $1 and "story_member"."user_id" = $2)',
      [STORY, USER],
      tables.story_member,
    ),
    on(
      'from "story_setting" where "story_setting"."story_id" = $1',
      [STORY],
      tables.story_setting,
    ),
    on(
      'from "story_passage" where ("story_passage"."story_id" = $1 and "story_passage"."number" = $2)',
      [STORY, PASSAGE],
      tables.story_passage,
    ),
    on(
      `${illustration} "story_illustration"."id" = $1`,
      [ILLUSTRATION],
      illustrations,
    ),
    on(
      `${illustration} ${ofPassage} and "story_illustration"."state" = $3)`,
      [STORY, PASSAGE, 'shown'],
      illustrations,
    ),
    on(
      `${illustration} ${ofPassage} and "story_illustration"."state" <> $3)`,
      [STORY, PASSAGE, 'failed'],
      illustrations,
    ),
    on(
      `= "story_illustration"."job_id" where ${ofPassage}) order by "story_illustration"."created_at" desc`,
      [STORY, PASSAGE],
      illustrations,
    ),
    on('insert into "story_illustration"', [STORY, PASSAGE, USER]),
    on('update "story_illustration" set', [ILLUSTRATION, 'pending']),
    on(
      'delete from "story_illustration" where "story_illustration"."story_id" = $1',
      [STORY],
      illustrations,
    ),
    on(
      'from "story_attempt" where "story_attempt"."id" = $1',
      [ATTEMPT],
      tables.story_attempt,
    ),
    on(
      'from "model_image_job" where "model_image_job"."id" = $1',
      [JOB],
      tables.model_image_job,
    ),
    on(
      'from "model_image_job" where ("model_image_job"."id" in ($1)',
      [JOB],
      tables.model_image_job,
    ),
    on('insert into "model_image_job"', ['scripted']),
    on('insert into "model_image_job_disposal"', [JOB]),
  ];
}

/** Usage's reads and writes, and the calls it settles: each names its payer, operation or attempt. */
function usageStatements(tables: Tables): Extra {
  const route = Object.values(ROUTE);
  const attempts = tables.usage_attempt;
  return [
    on(
      'from "usage_account" where "usage_account"."user_id" = $1',
      [USER],
      tables.usage_account,
    ),
    on(
      'from "usage_account" where "usage_account"."id" = $1',
      [ACCOUNT],
      tables.usage_account,
    ),
    on(
      'from "usage_freeze_change" where "usage_freeze_change"."account_id" is null order by',
      [],
      tables.usage_freeze_change,
    ),
    on(
      'from "usage_freeze_change" where "usage_freeze_change"."account_id" = $1 order by',
      [ACCOUNT],
      tables.usage_freeze_change,
    ),
    on('from "usage_limit" where', ['scripted', ACCOUNT], tables.usage_limit),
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
    on(
      'from "usage_attempt" where "usage_attempt"."id" = $1',
      [PAID],
      attempts,
    ),
    on(
      'from "usage_attempt" where "usage_attempt"."operation_id" = $1',
      [OPERATION],
      attempts,
    ),
    on(
      'from "usage_attempt" inner join "usage_operation"',
      [OPERATION, 'call-0', 'run-1'],
      attempts,
    ),
    {
      // A moved attempt is read in its new state afterwards.
      ...on(
        /^update "usage_attempt" set "state" .* where "usage_attempt"."id" = \$/,
        [PAID],
        attempts,
      ),
      answer: (statement) => {
        for (const attempt of attempts ?? []) {
          Object.assign(attempt, { state: statement.values[0] });
        }
        return storedRows(attempts ?? [])(statement);
      },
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
    on('insert into "usage_allocation"', ['scripted']),
    on('from "usage_flag" where ("usage_flag"."attempt_id" = $1', [PAID]),
    on('from "usage_flag" inner join "usage_attempt"', [OPERATION]),
    on(/^update "usage_flag" set .*"usage_flag"."attempt_id" = \$/, [PAID]),
    on('from "usage_settlement" inner join "usage_attempt"', [OPERATION]),
    on('insert into "usage_settlement"', [PAID]),
    on(
      'from "model_call" where "model_call"."operation_id" = $1',
      [OPERATION],
      tables.model_call,
    ),
    on(/^update "model_call" set .* where \("model_call"."id" = \$/, [
      'call-1',
    ]),
  ];
}

/**
 * A scripted database over the given table rows; a table not given is empty. `extra` answers
 * first. What a case reaches differs, so these statements are optional; one that lost the
 * identity that finds its rows, or is not here, is refused.
 */
export function serverOf(tables: Tables, extra: Extra = []) {
  const shared = [
    ...BACKGROUND,
    ...storyStatements(tables),
    ...usageStatements(tables),
  ];
  return scriptedDatabase([
    ...extra,
    ...shared.map((statement) => ({ ...statement, optional: true })),
  ]);
}

/** The story's text scope, erased: whatever a case does must ask for it. */
export const erasedScope: ExpectedStatement = {
  statement: 'from text_scope where id = $1',
  values: [STORY],
  answer: [{ erased: true }],
};

type Values = Record<string, unknown>;

/** A full table row keyed by database column name; columns not given are null. */
export const rowOf = (table: Table, values: Values): Values =>
  storedRow(table, values);

/** Usage's operation as it is read, with its deadline not passed. */
export const operationRow = (values: Values): Values => ({
  ...rowOf(usageOperation, values),
  '"deadline" <= now()': false,
  // A repeated opening compares the deadline it is given.
  '"deadline" = $1::timestamptz': true,
});

export const storyRow = () => rowOf(story, { id: STORY });
export const memberRow = (canPlay: boolean) =>
  rowOf(storyMember, {
    id: 'member-1',
    can_admin: false,
    can_read: true,
    can_play: canPlay,
  });
export const settingRow = () =>
  rowOf(storySetting, { story_id: STORY, mode: 'scripted', inspect: false });

export const writes = (
  statements: readonly Statement[],
  verb: string,
  table: string,
) => statements.filter((s) => s.text.startsWith(`${verb} "${table}"`));

export const TEXT = '00000000-0000-4000-8000-000000000005';

/** The rows of a story whose passage is `text` (or whose text is erased), and a play-capable member. */
export async function passageOf(
  text: string,
  options: { erased?: boolean | undefined } = {},
): Promise<{ tables: Tables; extra: Extra }> {
  const frame = await encodeFull(text);
  const chain = {
    target: TEXT,
    id: TEXT,
    digest: digestOf(text),
    base_id: null,
    encoding: frame.encoding,
    payload: options.erased ? null : frame.payload,
    erased_at: options.erased ? '2026-01-01' : null,
  };
  return {
    tables: {
      story_passage: [{ number: PASSAGE, text_id: TEXT }],
      story_member: [memberRow(true)],
    },
    extra: [
      {
        statement: 'with recursive c(',
        values: [STORY, [TEXT]],
        answer: [chain],
        optional: true,
      },
    ],
  };
}

// Shared fixtures of the illustration unit tests: a scripted database that answers each statement
// from per-table rows (as the Usage and Story Play tables would hold them) and the story's rows.
// Statements are asserted by what they write, never by their exact text.
import type { Table } from 'drizzle-orm';
import { digestOf, encodeFull } from '@offscreen/text-versioning';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  storedTable,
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
export const NOW = new Date('2026-06-01T12:00:00.000Z');

export type Tables = Record<string, readonly Record<string, unknown>[]>;
export type Extra = readonly ExpectedStatement[];

/** The tables these cases reach, and the identities their rows go by. */
const KEYS: Readonly<Record<string, readonly string[]>> = {
  story: [STORY],
  story_member: [USER],
  story_passage: [STORY],
  story_setting: [STORY],
  story_illustration: [STORY, ILLUSTRATION],
  story_attempt: [ATTEMPT],
  model_call: [OPERATION, 'call-1'],
  model_image_job: [JOB],
  model_image_job_disposal: [JOB],
  usage_account: [USER, ACCOUNT],
  usage_limit: [ACCOUNT],
  usage_operation: [OPERATION],
  usage_attempt: [OPERATION, PAID],
  usage_allocation: [OPERATION],
  usage_flag: [OPERATION, PAID],
  usage_settlement: [OPERATION, PAID],
};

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
].map((statement) => ({ ...statement, optional: true }));

/** A moved attempt is read in its new state afterwards, as Usage's own reads would. */
const moving = (attempts: Tables[string]): ExpectedStatement => ({
  statement: /^update "usage_attempt" set "state" .*"id" = \$\d+( returning|$)/,
  values: [PAID],
  optional: true,
  answer: (statement) => {
    for (const attempt of attempts) {
      Object.assign(attempt, { state: statement.values[0] });
    }
    return statement.text.includes(' returning ')
      ? storedRows(attempts)(statement)
      : [];
  },
});

/**
 * A scripted database over the given table rows; a table not given is empty. `extra` answers
 * before the tables. What a case reaches differs, so the shared tables are optional; a statement
 * on any other table, or one that names none of a table's rows, is refused.
 */
export function serverOf(tables: Tables, extra: Extra = []) {
  return scriptedDatabase([
    ...extra,
    ...BACKGROUND,
    moving(tables.usage_attempt ?? []),
    ...Object.entries(KEYS).map(([name, keys]) => ({
      ...storedTable(name, tables[name] ?? [], keys),
      optional: true,
    })),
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

/** The rows of a story whose first passage is `text` (or whose text is erased), and a play-capable member. */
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
      story_passage: [{ number: 1, text_id: TEXT }],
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

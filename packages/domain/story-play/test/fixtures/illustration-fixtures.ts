// Shared fixtures of the illustration and erasure unit tests: a scripted database that answers each
// statement from the rows of the story's tables, Usage's fake with the participant's account, and the
// story's rows.
// Statements are asserted by what they write, never by their exact text.
import type { Table } from 'drizzle-orm';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import { story, storyMember } from '@offscreen/stories/db';
import { fakeUsage, type SeededOperation } from '@offscreen/usage/testing';
import { storySetting } from '../../src/db/tables/progression.table.js';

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

/** The story's text scope, and what an erasure issues beside its attempts. */
const BACKGROUND: Extra = [
  { statement: 'FROM text_scope WHERE id = $1', values: [STORY] },
  { statement: 'INSERT INTO text_scope', values: [STORY] },
  { statement: 'UPDATE stored_text SET payload = NULL', values: [STORY] },
  { statement: /^update story_attempt set .*story_id = \$1/, values: [STORY] },
  { statement: /^update story_passage set /, values: [STORY] },
  { statement: /^update story_setup set /, values: [STORY] },
  { statement: /^update story_step set /, values: [STORY] },
  { statement: /update story_workspace_revision /, values: [STORY] },
  { statement: /^update "story" set /, values: [' ', STORY] },
  { statement: 'update "story_configuration" set', values: ['""', STORY] },
  {
    statement: 'delete from "story_configuration_reference"',
    values: [STORY],
  },
  // The story took in no collection: Document Collections finds nothing to give back.
  {
    statement: "current_setting('transaction_isolation')",
    answer: [{ level: 'read committed' }],
  },
  { statement: 'from "collection_adoption" where', values: [STORY] },
  { statement: 'DELETE FROM collection_adoption', values: [STORY] },
  // The story's Library is gone already: what its erasure deletes is Document Collections' own.
  { statement: 'from "document_collection"' },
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
      `= "story_illustration"."job_id" where ${ofPassage} and "story_illustration"."offer_number" = $3 and "story_illustration"."state" = $4)`,
      [STORY, PASSAGE, 1, 'shown'],
      illustrations,
    ),
    on(
      `${illustration} ${ofPassage}) order by`,
      [STORY, PASSAGE],
      illustrations,
    ),
    on(
      'from "story_illustration_offer" where ("story_illustration_offer"."story_id" = $1 and "story_illustration_offer"."passage_number" = $2)',
      [STORY, PASSAGE],
      tables.story_illustration_offer,
    ),
    on('insert into "story_illustration"', [STORY, PASSAGE, USER]),
    on('update "story_illustration" set', [ILLUSTRATION, 'pending']),
    on(
      'delete from "story_illustration" where "story_illustration"."story_id" = $1',
      [STORY],
      illustrations,
    ),
    on(
      'delete from "story_illustration_offer" where "story_illustration_offer"."story_id" = $1',
      [STORY],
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

/** Usage with the participant's account, and the operation of an attempt when the case has one. */
export const storyUsage = (operation?: Partial<SeededOperation>) =>
  fakeUsage({
    accounts: [{ userId: USER, accountId: ACCOUNT }],
    operations:
      operation === undefined
        ? []
        : [{ operationId: OPERATION, accountId: ACCOUNT, ...operation }],
  });

/**
 * A scripted database over the given table rows; a table not given is empty. `extra` answers
 * first. What a case reaches differs, so these statements are optional; one that lost the
 * identity that finds its rows, or is not here, is refused.
 */
export function serverOf(tables: Tables, extra: Extra = []) {
  const shared = [...BACKGROUND, ...storyStatements(tables)];
  return scriptedDatabase([
    ...extra,
    ...shared.map((statement) => ({ ...statement, optional: true })),
  ]);
}

/** The story's text scope, erased: whatever a case does must ask for it. */
export const erasedScope: ExpectedStatement = {
  statement: 'FROM text_scope WHERE id = $1',
  values: [STORY],
  answer: [{ erased: true }],
};

type Values = Record<string, unknown>;

/** A full table row keyed by database column name; columns not given are null. */
export const rowOf = (table: Table, values: Values): Values =>
  storedRow(table, values);

export const storyRow = (patch: object = {}) =>
  rowOf(story, { id: STORY, ...patch });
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

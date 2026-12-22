// Shared fixtures of the illustration unit tests: a scripted database that answers each statement
// from per-table rows (as the Usage and Story Play tables would hold them), the job's record and
// its dependencies. Statements are asserted by what they write, never by their exact text.
import { getTableColumns, type Table } from 'drizzle-orm';
import { digestOf, encodeFull } from '@offscreen/text-versioning';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';

export const STORY = '00000000-0000-4000-8000-000000000001';
export const ILLUSTRATION = '00000000-0000-4000-8000-000000000002';
export const NOW = new Date('2026-06-01T12:00:00.000Z');

export type Tables = Record<string, readonly Record<string, unknown>[]>;
export type Extra = (
  statement: Statement,
) => readonly Record<string, unknown>[] | Error | undefined;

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
      story_member: [
        { id: 'member-1', can_admin: false, can_read: true, can_play: true },
      ],
    },
    extra: (s) => (s.text.includes('recursive') ? [chain] : undefined),
  };
}

export const USER = '00000000-0000-4000-8000-000000000009';

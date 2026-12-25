import type { FieldDef, QueryResult } from 'pg';
import type { Row, ScriptedAnswer } from './scripted-database.types.js';

interface DriverQuery {
  readonly text: string;
  readonly values?: readonly unknown[];
  readonly rowMode?: string;
}

export function toResult(
  text: string,
  answer: Exclude<ScriptedAnswer, Error>,
  arrayMode: boolean,
): QueryResult {
  const rows = 'rows' in answer ? answer.rows : answer;
  const rowCount = 'rows' in answer ? answer.rowCount : undefined;
  return {
    command: commandOf(text),
    rowCount: rowCount ?? rows.length,
    oid: 0,
    fields: fieldsOf(rows[0]),
    rows: arrayMode ? rows.map((row) => Object.values(row)) : [...rows],
  };
}

export function readQuery(
  config: unknown,
  values: unknown,
): {
  readonly text: string;
  readonly values: readonly unknown[];
  readonly arrayMode: boolean;
} {
  const query: DriverQuery = isDriverQuery(config)
    ? config
    : { text: typeof config === 'string' ? config : '' };
  return {
    text: query.text,
    values: Array.isArray(values) ? values : (query.values ?? []),
    arrayMode: query.rowMode === 'array',
  };
}

/** Row-returning commands report their row count; others report what the handler said. */
function commandOf(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').toUpperCase();
}

function fieldsOf(row: Row | undefined): FieldDef[] {
  return Object.keys(row ?? {}).map((name) => ({
    name,
    tableID: 0,
    columnID: 0,
    dataTypeID: 0,
    dataTypeSize: 0,
    dataTypeModifier: 0,
    format: 'text',
  }));
}

function isDriverQuery(value: unknown): value is DriverQuery {
  return (
    typeof value === 'object' &&
    value !== null &&
    'text' in value &&
    typeof value.text === 'string'
  );
}

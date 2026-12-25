import type { Statement } from '@offscreen/db/testing';

/** One row that an insert or update of the query builder wrote, read back from its statement. */
export interface WrittenRow {
  readonly write: string;
  /**
   * Each written column with its value; one the database works out keeps its SQL, or is `default`.
   * An update also has the columns it finds its rows by; one it changes too is there as `was …`.
   */
  readonly row: Readonly<Record<string, unknown>>;
}

const INSERT =
  /^insert into "(\w+)" \((.+?)\) values \((.+?)\)(?: on | returning |$)/;
const UPDATE = /^update "(\w+)" set (.+?) where (.+?)(?: returning |$)/;
/** One condition of an update: a column that has a value, or one of several. */
const FOUND_BY = /"\w+"\."(\w+)" (?:= (\$\d+)|in \(([^)]+)\))/g;

/** The rows written, in the order of their statements; a statement that only reads is left out. */
export function listWrites(
  statements: readonly Statement[],
): readonly WrittenRow[] {
  return statements.flatMap((statement) => [
    ...readInsert(statement),
    ...readUpdate(statement),
  ]);
}

function readInsert({ text, values }: Statement): readonly WrittenRow[] {
  const [, table, columns = '', rows = ''] = INSERT.exec(text) ?? [];
  if (table === undefined) {
    return [];
  }
  const names = columns.split(', ').map((name) => name.replaceAll('"', ''));
  return rows.split('), (').map((places) => {
    const written = places.split(', ').map((place) => readPlace(place, values));
    return {
      write: `insert ${table}`,
      row: Object.fromEntries(names.map((name, at) => [name, written[at]])),
    };
  });
}

function readUpdate({ text, values }: Statement): readonly WrittenRow[] {
  const [, table, columns = '', conditions = ''] = UPDATE.exec(text) ?? [];
  if (table === undefined) {
    return [];
  }
  const written = Object.fromEntries(
    columns.split(', ').map((column): [string, unknown] => {
      const [name = '', ...to] = column.split(' = ');
      return [name.replaceAll('"', ''), readPlace(to.join(' = '), values)];
    }),
  );
  const found = [...conditions.matchAll(FOUND_BY)].map(
    ([, name = '', one, several = '']): [string, unknown] => [
      name in written ? `was ${name}` : name,
      one === undefined
        ? several.split(', ').map((place) => readPlace(place, values))
        : readPlace(one, values),
    ],
  );
  return [
    {
      write: `update ${table}`,
      row: { ...Object.fromEntries(found), ...written },
    },
  ];
}

/** The parameter a place stands for, with or without a cast; an expression has its parameters filled in. */
function readPlace(place: string, values: readonly unknown[]): unknown {
  const parameter = /^\$(\d+)(?:::\w+)?$/.exec(place)?.[1];
  return parameter === undefined
    ? place.replaceAll(/\$(\d+)/g, (_, at) => String(values[Number(at) - 1]))
    : values[Number(parameter) - 1];
}

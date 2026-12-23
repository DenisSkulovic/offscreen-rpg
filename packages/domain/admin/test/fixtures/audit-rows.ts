// Reads back what one audit INSERT stored.
export type AuditRow = Record<string, unknown>;

const camel = (column: string) =>
  column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** The rows of one multi-row audit INSERT, keyed by property name; `default` columns are left out. */
export function auditRowsOf(
  text: string,
  values: readonly unknown[],
): AuditRow[] {
  const [columnList = '', tuples = ''] = text
    .slice(text.indexOf('('))
    .split(') values ');
  const columns = columnList.replace(/[("]/g, '').split(', ').map(camel);
  return (tuples.match(/\(([^)]*)\)/g) ?? []).map((tuple) => {
    const row: AuditRow = {};
    tuple
      .slice(1, -1)
      .split(', ')
      .forEach((cell, index) => {
        const column = columns[index];
        if (column !== undefined && cell !== 'default') {
          row[column] = values[Number(cell.slice(1)) - 1];
        }
      });
    return row;
  });
}

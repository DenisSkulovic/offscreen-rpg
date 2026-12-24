// Reads the archive folders and the ledger's tables, for the check of this repository and for the fixture trees.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LEDGER_HEADER = 'Item|Closed|Outcome|Locator';

const cellsOf = (line: string): string[] =>
  line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());

type LedgerRow = Readonly<{ file: string; cells: readonly string[] }>;

/** Rows of every pruned-items table in the ledger. */
export const ledgerRows = (base: string): LedgerRow[] =>
  readdirSync(join(base, 'work/ledger'))
    .filter((file) => file.endsWith('.md'))
    .flatMap((file) => {
      const text = readFileSync(join(base, 'work/ledger', file), 'utf8');
      // A table is a run of lines that start with a bar: its header, the divider and its rows.
      const tables = text.match(/(?:^\|.*\n?)+/gm) ?? [];
      return tables
        .map((table) => table.trimEnd().split('\n').map(cellsOf))
        .filter(([header]) => header?.join('|') === LEDGER_HEADER)
        .flatMap(([, , ...rows]) => rows.map((cells) => ({ file, cells })));
    });

const dirs = (path: string): string[] =>
  existsSync(path)
    ? readdirSync(path, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    : [];

type ArchivedItem = Readonly<{ month: string; area: string; leaf: string }>;

/** Every item folder under work/archive/<month>/<area>/. */
export const archivedItems = (base: string): ArchivedItem[] =>
  dirs(join(base, 'work/archive')).flatMap((month) =>
    dirs(join(base, 'work/archive', month)).flatMap((area) =>
      dirs(join(base, 'work/archive', month, area)).map((leaf) => ({
        month,
        area,
        leaf,
      })),
    ),
  );

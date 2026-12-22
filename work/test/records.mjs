// Reads the archive folders and the ledger's tables, for the check of this repository and for the fixture trees.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ledgerHeader = '| Item | Closed | Outcome | Locator |';

// Rows of every pruned-items table in the ledger.
export const ledgerRows = (base) =>
  readdirSync(join(base, 'work/ledger'))
    .filter((f) => f.endsWith('.md'))
    .flatMap((file) => {
      const lines = readFileSync(join(base, 'work/ledger', file), 'utf8').split(
        '\n',
      );
      const rows = [];
      for (let i = 0; i < lines.length; i++) {
        const cellsOf = (line) =>
          line
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim())
            .join('|');
        if (cellsOf(lines[i]) !== cellsOf(ledgerHeader)) continue;
        for (let j = i + 2; j < lines.length && lines[j].startsWith('|'); j++) {
          rows.push({
            file,
            cells: lines[j]
              .split('|')
              .slice(1, -1)
              .map((c) => c.trim()),
          });
        }
      }
      return rows;
    });

const dirs = (path) =>
  existsSync(path)
    ? readdirSync(path, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
    : [];

// Every item folder under work/archive/<month>/<area>/.
export const archivedItems = (base) =>
  dirs(join(base, 'work/archive')).flatMap((month) =>
    dirs(join(base, 'work/archive', month)).flatMap((area) =>
      dirs(join(base, 'work/archive', month, area)).map((leaf) => ({
        month,
        area,
        leaf,
      })),
    ),
  );

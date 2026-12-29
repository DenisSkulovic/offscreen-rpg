// The `## X` sections of the sets: their table rows, and which units lack one (trace rule 7).
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

/** What a trace rule refuses or reports, and the unit it concerns. */
export type Finding = Readonly<{ unit: string; text: string }>;
/** A row's cells, and how many its table's header has, so a row with a missing cell can be told. */
export type Row = Readonly<{ cells: readonly string[]; columns: number }>;

const DIVIDER = /^\s*\|[\s:|-]*-[\s:|-]*$/;
const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

/** Every row of every table in the section, without the header rows; undefined without the section. */
export function sectionRows(file: string, heading: string): Row[] | undefined {
  const section = new RegExp(
    `^## ${heading}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`,
    'm',
  ).exec(readFileSync(file, 'utf8'))?.[1];
  if (section === undefined) {
    return undefined;
  }
  const lines = section.split('\n');
  const rows: Row[] = [];
  let columns = 0;
  for (const [i, line] of lines.entries()) {
    if (!line.trim().startsWith('|')) {
      columns = 0;
    } else if (DIVIDER.test(lines[i + 1] ?? '')) {
      columns = cellsOf(line).length;
    } else if (!DIVIDER.test(line)) {
      rows.push({ cells: cellsOf(line), columns });
    }
  }
  return rows;
}

type Repository = Readonly<{
  root: string;
  files: readonly string[];
  setFiles: readonly string[];
}>;

/**
 * Packages and apps with a set but no `## Folders` section, or with service files but no
 * `## Services` section. Named, not blocking; against a target, a removed section is refused.
 */
export function missingSections({
  root,
  files,
  setFiles,
}: Repository): Finding[] {
  const units = new Map<string, Set<string>>(); // unit -> the headings its sets have
  for (const file of setFiles) {
    const unit = relative(root, dirname(file));
    if (!/^(packages|apps)\//.test(unit)) {
      continue;
    }
    const has = units.get(unit) ?? new Set();
    for (const heading of ['Folders', 'Services']) {
      if (sectionRows(file, heading)) {
        has.add(heading);
      }
    }
    units.set(unit, has);
  }
  const paths = files.map((file) => relative(root, file));
  const hasServices = (unit: string): boolean =>
    paths.some(
      (path) =>
        path.startsWith(`${unit}/src/`) &&
        !path.startsWith(`${unit}/src/testing/`) &&
        path.endsWith('.service.ts'),
    );
  return [...units].flatMap(([unit, has]) =>
    ['Folders', 'Services']
      .filter((h) => !has.has(h) && (h === 'Folders' || hasServices(unit)))
      .map((h) => ({
        unit,
        text: `${unit} has a set and no \`## ${h}\` section`,
      })),
  );
}

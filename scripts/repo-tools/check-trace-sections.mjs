// The `## X` sections of the sets: their table rows, and which units lack one (trace rule 7).
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

const DIVIDER = /^\s*\|[\s:|-]*-[\s:|-]*$/;
const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

// Every row of every table in the section, without the header rows; undefined without the section.
// `columns` is the header's cell count, so a row with a missing cell can be told.
export function sectionRows(file, heading) {
  const section = new RegExp(
    `^## ${heading}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`,
    'm',
  ).exec(readFileSync(file, 'utf8'));
  if (!section) return undefined;
  const lines = section[1].split('\n');
  const rows = [];
  let columns;
  lines.forEach((line, i) => {
    if (!line.trim().startsWith('|')) columns = undefined;
    else if (DIVIDER.test(line)) return;
    else if (DIVIDER.test(lines[i + 1] ?? '')) columns = cellsOf(line).length;
    else rows.push({ cells: cellsOf(line), columns });
  });
  return rows;
}

// Packages and apps with a set but no `## Files` section, or with service files but no
// `## Services` section. Named, not blocking; against a target, a removed section is refused.
export function missingSections({ root, files, setFiles }) {
  const units = new Map(); // unit -> the headings its sets have
  for (const file of setFiles) {
    const unit = relative(root, dirname(file));
    if (!/^(packages|apps)\//.test(unit)) continue;
    const has = units.get(unit) ?? new Set();
    for (const heading of ['Files', 'Services'])
      if (sectionRows(file, heading)) has.add(heading);
    units.set(unit, has);
  }
  const hasServices = (unit) =>
    files
      .map((f) => relative(root, f))
      .some(
        (f) =>
          f.startsWith(`${unit}/src/`) &&
          !f.startsWith(`${unit}/src/testing/`) &&
          f.endsWith('.service.ts'),
      );
  return [...units].flatMap(([unit, has]) =>
    ['Files', 'Services']
      .filter((h) => !has.has(h) && (h === 'Files' || hasServices(unit)))
      .map((h) => ({
        unit,
        text: `${unit} has a set and no \`## ${h}\` section`,
      })),
  );
}

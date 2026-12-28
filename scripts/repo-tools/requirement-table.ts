// The tables of docs/system/engineering-environment.md, for the checks that compare them with the
// repository: ci-scope.check.ts, ci-jobs.check.ts and local-tasks.check.ts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const REQUIREMENT = 'docs/system/engineering-environment.md';

/** The rows of each table of the section, without their heads. */
export function readTables(section: string): string[][] {
  return readFileSync(REQUIREMENT, 'utf8')
    .split(/^### /mu)
    .filter((text) => text.startsWith(`${section}\n`))
    .flatMap((text) => text.split(/\n(?!\|)/u))
    .filter((block) => block.includes('\n|'))
    .map((block) =>
      block
        .split('\n')
        .filter((line) => line.startsWith('|'))
        .slice(2),
    );
}

/** The cells of a row; one with another number of cells is refused. */
export function toCells(line: string, count: number): string[] {
  const cells = line
    .split(/(?<!\\)\|/u)
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.equal(cells.length, count, `cells in ${line}`);
  return cells;
}

/** The parts of a cell that stand in backticks; where `only`, nothing else may stand there. */
export function toCode(cell: string, only: boolean): string[] {
  if (only) {
    assert.match(cell, /^`[^`]+`(?:, `[^`]+`)*$/u);
  }
  return Array.from(cell.matchAll(/`([^`]+)`/gu), ([, code = '']) => code);
}

/** Every file of the repository. */
export const files = execFileSync('git', ['ls-files', '-z'], {
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
})
  .split('\0')
  .filter(Boolean);

/** Node's globs pass over names that begin with a dot; here they are names like any other. */
const withoutDots = (name: string) => name.replace(/(^|[/{,])\.(?=\w)/gu, '$1');
const matches = (file: string, glob: string) =>
  path.matchesGlob(withoutDots(file), withoutDots(glob));

interface Row {
  change: string;
  globs: readonly string[];
}

/** The last row that names the file, among the first `count` rows. */
export function findRow(
  rows: readonly Row[],
  file: string,
  count = rows.length,
): number {
  return rows
    .slice(0, count)
    .findLastIndex(({ globs }) => globs.some((glob) => matches(file, glob)));
}

/** The rows that are the last one for no file, and the patterns that name none. */
export function findUnused(rows: readonly Row[]): string[] {
  const used = new Set(files.map((file) => findRow(rows, file)));
  assert.ok(rows.length > 0);
  return rows.flatMap(({ change, globs }, index) => [
    ...(used.has(index) ? [] : [change]),
    ...globs.filter((glob) => !files.some((file) => matches(file, glob))),
  ]);
}

/** What is wrong, one line for each file, in full: the reader has to change the row or the inputs. */
export const expectNone = (lines: readonly string[]) => {
  assert.equal(lines.join('\n'), '');
};

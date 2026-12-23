// Trace check rule 5: a set's service table and the unit's service files name the same classes.
// Part of check-trace.mjs, which finds the sets and statements and decides what blocks.
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { sectionRows } from './check-trace-sections.mjs';

const CITED = /\b([A-Z]{2,5})-(\d+)(?:\s+to\s+\1-(\d+))?/g;
const serviceRows = (file) =>
  sectionRows(file, 'Services')?.flatMap(
    ({ cells: [first = '', , ids = ''] }) => {
      const name = /^`(\w+)`/.exec(first)?.[1];
      return name
        ? [{ name, notBuilt: first.includes('(not built)'), ids }]
        : [];
    },
  );
// The IDs a cell cites: a range's ends must be declared; a retired ID inside it is not counted.
function citedIds(cell, { unit, set }, statements, report) {
  const ids = new Set();
  const declared = (id) => statements.get(id)?.unit === unit;
  for (const [range, prefix, from, to = from] of cell.matchAll(CITED)) {
    if (Number(from) > Number(to))
      report(unit, `${set} cites the reversed range ${range}`);
    for (const end of new Set([from, to]))
      if (!declared(`${prefix}-${end}`))
        report(
          unit,
          `${set} cites ${prefix}-${end}, which the set does not declare`,
        );
    for (let n = Number(from); n <= Number(to); n++)
      if (declared(`${prefix}-${n}`)) ids.add(`${prefix}-${n}`);
  }
  return ids;
}
function serviceClasses(unit, { files, rel }, report) {
  const found = new Map(); // class -> file
  const sources = files.filter(
    (f) =>
      f.endsWith('.service.ts') &&
      rel(f).startsWith(`${unit}/src/`) &&
      !rel(f).startsWith(`${unit}/src/testing/`),
  );
  for (const file of sources) {
    const names = [
      ...readFileSync(file, 'utf8').matchAll(/export class (\w+Service)\b/g),
    ];
    if (names.length === 0)
      report(unit, `${rel(file)} exports no class named *Service`);
    for (const [, name] of names) found.set(name, rel(file));
  }
  return found;
}
function checkServiceList(file, repository, report) {
  const { rel, statements } = repository;
  const rows = serviceRows(file);
  if (!rows) return;
  const unit = rel(dirname(file));
  const set = rel(file);
  const classes = serviceClasses(unit, repository, report);
  const listed = new Set(rows.map((row) => row.name));
  for (const [name, source] of classes)
    if (!listed.has(name))
      report(unit, `${source} exports ${name}, which no row of ${set} names`);
  const seen = new Set();
  const named = new Set();
  for (const row of rows) {
    if (named.has(row.name))
      report(unit, `${set} names ${row.name} in more than one row`);
    named.add(row.name);
    if (!row.notBuilt && !classes.has(row.name))
      report(unit, `${set} names ${row.name}, which no service file exports`);
    for (const id of citedIds(row.ids, { unit, set }, statements, report)) {
      if (seen.has(id)) report(unit, `${set} has ${id} in more than one row`);
      seen.add(id);
    }
  }
}

export function serviceListFindings({ root, files, setFiles, statements }) {
  const repository = {
    files,
    statements,
    rel: (path) => relative(root, path) || '.',
  };
  const findings = [];
  const report = (unit, text) => findings.push({ unit, text });
  for (const file of setFiles) checkServiceList(file, repository, report);
  return findings;
}

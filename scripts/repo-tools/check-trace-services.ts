// Trace check rule 5: a set's service table and the unit's service files name the same classes.
// Part of check-trace.ts, which finds the sets and statements and decides what blocks.
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import ts from 'typescript';

import { sectionRows, type Finding } from './check-trace-sections.ts';
import type { Statement } from './check-trace-statements.ts';

type Report = (unit: string, text: string) => void;
type Statements = ReadonlyMap<string, Statement>;
type ServiceRow = Readonly<{ name: string; notBuilt: boolean; ids: string }>;
type DeclaredClass = Readonly<{
  file: string;
  verb: 'exports' | 'declares';
}>;
/** The set of a unit, by the path the findings name it by. */
type UnitSet = Readonly<{ unit: string; set: string; statements: Statements }>;
type Repository = Readonly<{
  files: readonly string[];
  statements: Statements;
  rel: (path: string) => string;
}>;

const CITED = /\b([A-Z]{2,5})-(\d+)(?:\s+to\s+\1-(\d+))?/g;
const serviceRows = (file: string): ServiceRow[] | undefined =>
  sectionRows(file, 'Services')?.flatMap(
    ({ cells: [first = '', , ids = ''] }) => {
      const name = /^`(\w+)`/.exec(first)?.[1];
      return name
        ? [{ name, notBuilt: first.includes('(not built)'), ids }]
        : [];
    },
  );
// The IDs a cell cites: a range's ends must be declared; a retired ID inside it is not counted.
function citedIds(
  cell: string,
  { unit, set, statements }: UnitSet,
  report: Report,
): ReadonlySet<string> {
  const ids = new Set<string>();
  const declared = (id: string): boolean => statements.get(id)?.unit === unit;
  for (const [range, prefix = '', from = '', to = from] of cell.matchAll(
    CITED,
  )) {
    if (Number(from) > Number(to)) {
      report(unit, `${set} cites the reversed range ${range}`);
    }
    for (const end of new Set([from, to])) {
      if (!declared(`${prefix}-${end}`)) {
        report(
          unit,
          `${set} cites ${prefix}-${end}, which the set does not declare`,
        );
      }
    }
    for (let n = Number(from); n <= Number(to); n++) {
      if (declared(`${prefix}-${String(n)}`)) {
        ids.add(`${prefix}-${String(n)}`);
      }
    }
  }
  return ids;
}
const isError = (node: ts.ClassLikeDeclaration): boolean =>
  node.heritageClauses?.some(
    ({ token, types: [base] }) =>
      token === ts.SyntaxKind.ExtendsKeyword &&
      base?.expression.getText().endsWith('Error'),
  ) ?? false;
// The classes a top-level statement makes: a declaration, or a class expression it binds.
type NamedClass = Readonly<{ name: string; node: ts.ClassLikeDeclaration }>;
const classesOf = (statement: ts.Statement): NamedClass[] => {
  if (ts.isClassDeclaration(statement)) {
    return [{ name: statement.name?.text ?? 'default', node: statement }];
  }
  if (ts.isExportAssignment(statement)) {
    return ts.isClassExpression(statement.expression)
      ? [{ name: 'default', node: statement.expression }]
      : [];
  }
  if (!ts.isVariableStatement(statement)) {
    return [];
  }
  return statement.declarationList.declarations.flatMap(
    ({ name, initializer }) =>
      initializer && ts.isClassExpression(initializer)
        ? [{ name: name.getText(), node: initializer }]
        : [],
  );
};
// Every top-level class of the file that is not an error, and whether its declaration exports it.
function declaredClasses(
  file: string,
): { name: string; verb: DeclaredClass['verb'] }[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  return source.statements.flatMap((statement) => {
    const exported =
      ts.canHaveModifiers(statement) &&
      ts
        .getModifiers(statement)
        ?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword);
    return classesOf(statement)
      .filter(({ node }) => !isError(node))
      .map(({ name }) => ({ name, verb: exported ? 'exports' : 'declares' }));
  });
}
function serviceClasses(
  unit: string,
  { files, rel }: Repository,
  report: Report,
): ReadonlyMap<string, DeclaredClass> {
  const found = new Map<string, DeclaredClass>();
  const sources = files.filter(
    (f) =>
      f.endsWith('.service.ts') &&
      rel(f).startsWith(`${unit}/src/`) &&
      !rel(f).startsWith(`${unit}/src/testing/`),
  );
  for (const file of sources) {
    const classes = declaredClasses(file);
    if (!classes.some(({ name }) => name.endsWith('Service'))) {
      report(unit, `${rel(file)} exports no class named *Service`);
    }
    for (const { name, verb } of classes) {
      found.set(name, { file: rel(file), verb });
    }
  }
  return found;
}
// Each row by itself and against the rows before it: its name, its class and its statements.
function checkRows(
  rows: readonly ServiceRow[],
  unitSet: UnitSet,
  classes: ReadonlyMap<string, DeclaredClass>,
  report: Report,
): void {
  const { unit, set } = unitSet;
  const seen = new Set<string>();
  const named = new Set<string>();
  for (const row of rows) {
    if (named.has(row.name)) {
      report(unit, `${set} names ${row.name} in more than one row`);
    }
    named.add(row.name);
    if (!row.notBuilt && !classes.has(row.name)) {
      report(unit, `${set} names ${row.name}, which no service file exports`);
    }
    if (row.notBuilt && classes.has(row.name)) {
      report(
        unit,
        `${set} marks ${row.name} (not built), and a service file declares it`,
      );
    }
    for (const id of citedIds(row.ids, unitSet, report)) {
      if (seen.has(id)) {
        report(unit, `${set} has ${id} in more than one row`);
      }
      seen.add(id);
    }
  }
}
function checkServiceList(
  file: string,
  repository: Repository,
  report: Report,
): void {
  const { rel, statements } = repository;
  const rows = serviceRows(file);
  if (!rows) {
    return;
  }
  const unit = rel(dirname(file));
  const set = rel(file);
  const classes = serviceClasses(unit, repository, report);
  const listed = new Set(rows.map((row) => row.name));
  for (const [name, { file: source, verb }] of classes) {
    if (!listed.has(name)) {
      report(unit, `${source} ${verb} ${name}, which no row of ${set} names`);
    }
  }
  checkRows(rows, { unit, set, statements }, classes, report);
}

export function serviceListFindings({
  root,
  setFiles,
  ...rest
}: Omit<Repository, 'rel'> &
  Readonly<{ root: string; setFiles: readonly string[] }>): Finding[] {
  const repository = {
    ...rest,
    rel: (path: string) => relative(root, path) || '.',
  };
  const findings: Finding[] = [];
  const report: Report = (unit, text) => {
    findings.push({ unit, text });
  };
  for (const file of setFiles) {
    checkServiceList(file, repository, report);
  }
  return findings;
}

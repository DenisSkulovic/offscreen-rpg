// Trace check rule 9: every server-side file is one of the kinds of file the service structure rule
// lists, and keeps to its shape and imports. Part of check-trace.ts.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

import type { Finding } from './check-trace-sections.ts';

const SERVER_SIDE = /^(packages\/(?!web\/)|apps\/(api|worker)$|tools\/)/;
const SOURCE = /^src\/.*(?<!\.d)\.[cm]?[jt]sx?$/;
const TEST = /\.(spec|test|integration)\.[cm]?[jt]sx?$/;
const KIND = /\.([a-z]+)\.[cm]?[jt]sx?$/;
const ENTRY = /^src\/(.*\/)?index\.ts$|^src\/(main|cli)\.ts$/;
const API_ENTRY = /^src\/(app|[a-z-]+-main|start-[a-z-]+)\.ts$/;
const CLASS_KINDS = [
  'service',
  'repository',
  'client',
  'codec',
  'tool',
  'state',
];
const DECLARATIONS = ['schema', 'types'];
const OTHER_KINDS = [
  'rules',
  'mapper',
  'table',
  'errors',
  'workflow',
  'activities',
  'entry',
  'module',
  'index',
];
const NEST_KINDS = [
  'controller',
  'guard',
  'filter',
  'pipe',
  'providers',
  'middleware',
];
const FORBIDDEN_IMPORTS: Readonly<Record<string, readonly string[]>> = {
  repository: ['service'],
  rules: ['service', 'repository', 'client'],
  mapper: ['service', 'repository', 'client'],
};

const kindsOf = (unit: string): ReadonlySet<string> =>
  new Set([
    ...CLASS_KINDS,
    ...DECLARATIONS,
    ...OTHER_KINDS,
    ...(unit === 'apps/api' ? NEST_KINDS : ['server']),
  ]);
const isEntry = (unit: string, path: string): boolean =>
  ENTRY.test(path) || (unit === 'apps/api' && API_ENTRY.test(path));

const isFunction = (node: ts.Expression | undefined): boolean =>
  node !== undefined &&
  (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
// The functions a statement at the top of a file declares, by name.
function declaredFunctions(statement: ts.Statement): string[] {
  if (ts.isFunctionDeclaration(statement)) {
    return [statement.name?.text ?? 'default'];
  }
  if (!ts.isVariableStatement(statement)) {
    return [];
  }
  return statement.declarationList.declarations
    .filter((declaration) => isFunction(declaration.initializer))
    .map(({ name }) => (ts.isIdentifier(name) ? name.text : 'default'));
}

function shapeFindings(
  kind: string,
  statements: readonly ts.Statement[],
): string[] {
  const isClassKind = kind === 'server' || CLASS_KINDS.includes(kind);
  if (!isClassKind && !DECLARATIONS.includes(kind)) {
    return [];
  }
  const found = statements
    .flatMap(declaredFunctions)
    .map((name) => `declares the function ${name}`);
  if (
    isClassKind &&
    !statements.some((statement) => ts.isClassDeclaration(statement))
  ) {
    found.push('declares no class');
  }
  return found;
}

/** The module an import or a re-export names. */
const moduleOf = (statement: ts.Statement): string => {
  const from =
    ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
      ? statement.moduleSpecifier
      : undefined;
  return from && ts.isStringLiteral(from) ? from.text : '';
};

function importFindings(
  kind: string,
  statements: readonly ts.Statement[],
): string[] {
  const forbidden = FORBIDDEN_IMPORTS[kind] ?? [];
  return statements
    .map(moduleOf)
    .filter((from) => from.startsWith('.'))
    .map((from) => ({
      from,
      imported: /\.([a-z]+)\.[cm]?js$/.exec(from)?.[1] ?? '',
    }))
    .filter(({ imported }) => forbidden.includes(imported))
    .map(({ from, imported }) => `imports a ${imported}: ${from}`);
}

function fileFindings(root: string, unit: string, path: string): string[] {
  const kind = KIND.exec(path)?.[1] ?? '';
  if (!kindsOf(unit).has(kind)) {
    return isEntry(unit, path) ? [] : ['has no kind'];
  }
  const text = readFileSync(join(root, unit, path), 'utf8');
  const { statements } = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
  );
  return [
    ...shapeFindings(kind, statements),
    ...importFindings(kind, statements),
  ];
}

export function kindFindings({
  root,
  files,
  units,
}: Readonly<{
  root: string;
  files: readonly string[];
  units: readonly string[];
}>): Finding[] {
  const all = files.map((file) => relative(root, file));
  return units
    .filter((unit) => SERVER_SIDE.test(unit))
    .flatMap((unit) =>
      all
        .filter((path) => path.startsWith(`${unit}/`))
        .map((path) => path.slice(unit.length + 1))
        .filter((path) => SOURCE.test(path) && !TEST.test(path))
        .flatMap((path) =>
          fileFindings(root, unit, path).map((text) => ({
            unit,
            text: `${unit}/${path} ${text}`,
          })),
        ),
    );
}

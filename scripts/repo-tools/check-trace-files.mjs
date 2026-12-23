// Trace check rule 6: a set's file tables and the unit's source files name the same files, and a
// folder imports only from the folders its row allows. Part of check-trace.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import ts from 'typescript';
import { sectionRows } from './check-trace-sections.mjs';

const SOURCE = /\.(ts|tsx|mts)$/;
const EXEMPT = /\.(test|spec|integration)\.[^/]*$|\.d(\.[^./]+)?\.[cm]?ts$/;

// Paths under src/, with `/` separators.
const sourcesOf = (src, under = '') =>
  !existsSync(join(src, under))
    ? []
    : readdirSync(join(src, under), { withFileTypes: true }).flatMap(
        (entry) => {
          const path = posix.join(under, entry.name);
          if (!entry.isDirectory()) return SOURCE.test(path) ? [path] : [];
          return entry.name === 'node_modules' ? [] : sourcesOf(src, path);
        },
      );

const unquoted = (cell) => /^`([^`]*)`/.exec(cell)?.[1] ?? cell;
const mayImport = (cell) =>
  cell === 'every folder'
    ? 'every'
    : new Set([...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]));

function parseTables(rows, set, report) {
  const folders = new Map(); // "db/" or "./" -> the folders it may import from, or 'every'
  const listed = new Map(); // file -> {notBuilt}
  for (const { cells, columns = 0 } of rows) {
    const [first = '', , third = ''] = cells;
    const name = unquoted(first);
    if (cells.length < columns || cells.includes(''))
      report(`row ${name} of ${set} has an empty cell`);
    if (name.endsWith('/')) folders.set(name, mayImport(third));
    else if (name !== '') {
      if (listed.has(name)) report(`${set} names ${name} in more than one row`);
      listed.set(name, { notBuilt: first.includes('(not built)') });
    }
  }
  return { folders, listed };
}

// The longest listed folder that contains the file; `./` holds only files directly in src/.
const folderOf = (file, folders) => {
  if (!file.includes('/')) return folders.has('./') ? './' : undefined;
  return [...folders.keys()]
    .filter((folder) => file.startsWith(folder))
    .sort((a, b) => b.length - a.length)[0];
};

// Every module specifier: import, export from, import() and the type `import('x').T`.
function specifiers(path) {
  const found = [];
  const visit = (node) => {
    let from;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      from = node.moduleSpecifier;
    else if (ts.isImportTypeNode(node)) from = node.argument.literal;
    else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    )
      from = node.arguments[0];
    if (from && ts.isStringLiteralLike(from)) found.push(from.text);
    ts.forEachChild(node, visit);
  };
  visit(
    ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
    ),
  );
  return found;
}

// The source file a relative specifier means: `.js` stands for `.ts`, a folder for its index.
function resolved(from, specifier, sources) {
  if (!/^\.\.?(\/|$)/.test(specifier)) return undefined;
  const path = posix.join(posix.dirname(from), specifier).replace(/\/$/, '');
  const stem = path.replace(/\.(js|jsx|mjs)$/, '');
  const base = path === '.' ? 'index' : `${path}/index`;
  return [path, stem, base]
    .flatMap((p) => [p, `${p}.ts`, `${p}.tsx`, `${p}.mts`, `${p}.d.ts`])
    .find((candidate) => sources.has(candidate));
}

function checkImports({ src, sources, folders, set }, file, report) {
  const own = folderOf(file, folders);
  const may = folders.get(own);
  if (may === undefined || may === 'every') return;
  for (const specifier of specifiers(join(src, file))) {
    const target = resolved(file, specifier, sources);
    if (!target) continue;
    const other = folderOf(target, folders);
    if (other && other !== own && !may.has(other))
      report(
        `${file} imports ${target}, and the \`${own}\` row of ${set} does not allow \`${other}\``,
      );
  }
}

function checkUnit({ src, set, rows }, report) {
  const { folders, listed } = parseTables(rows, set, report);
  const sources = new Set(sourcesOf(src));
  const checked = [...sources].filter((file) => !EXEMPT.test(file));
  for (const [file, { notBuilt }] of listed)
    if (!notBuilt && !sources.has(file))
      report(`${set} names ${file}, which does not exist`);
  for (const file of checked) {
    if (!listed.has(file)) report(`${file} has no row in ${set}`);
    if (!folderOf(file, folders))
      report(`${file} is in no folder that ${set} describes`);
    checkImports({ src, sources, folders, set }, file, report);
  }
}

export function fileListFindings({ root, setFiles }) {
  const findings = [];
  for (const file of setFiles) {
    const unit = relative(root, dirname(file)) || '.';
    const rows = sectionRows(file, 'Files');
    if (!rows) continue;
    const report = (text) => findings.push({ unit, text });
    const src = join(dirname(file), 'src');
    checkUnit({ src, set: relative(root, file), rows }, report);
  }
  return findings;
}

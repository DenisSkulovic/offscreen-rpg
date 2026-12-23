// Trace check rule 6: a set's file tables and the unit's source files name the same files, and a
// folder imports only from the folders its row allows. Part of check-trace.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import ts from 'typescript';
import { sectionRows } from './check-trace-sections.mjs';

const SOURCE = /\.([cm]?[tj]s|[tj]sx)$/;
const TEST = /\.(test|spec|integration)\.(ts|tsx|mts)$/;
const DECLARATION = /\.d(\.[^./]+)?\.[cm]?ts$/;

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
  const once = (map, name, value, finding) => {
    if (map.has(name)) report(finding);
    map.set(name, value);
  };
  for (const { cells, columns = 0 } of rows) {
    const [first = '', , third = ''] = cells;
    const name = unquoted(first);
    if (cells.length < columns || cells.includes(''))
      report(`row ${name} of ${set} has an empty cell`);
    if (name.endsWith('/'))
      once(
        folders,
        name,
        mayImport(third),
        `${set} describes ${name} in more than one row`,
      );
    else if (name !== '')
      once(
        listed,
        name,
        { notBuilt: first.includes('(not built)') },
        `${set} names ${name} in more than one row`,
      );
  }
  return { folders, listed };
}

// The folders a folder may import that the circle rule covers: `./` is outside it.
const permitted = (folder, folders) => {
  const may = folders.get(folder);
  return [...(may === 'every' ? folders.keys() : may)].filter(
    (other) => other !== folder && other !== './' && folders.has(other),
  );
};
const reachable = (start, folders) => {
  const seen = new Set(permitted(start, folders));
  for (const folder of seen)
    // a Set iterates what is added while it runs
    for (const next of permitted(folder, folders)) seen.add(next);
  return seen;
};

// Every folder named is described, and no folders may import each other, directly or not.
function checkPermissions(folders, set, report) {
  for (const [folder, may] of folders)
    for (const other of may === 'every' ? [] : may)
      if (!folders.has(other))
        report(
          `the \`${folder}\` row of ${set} allows \`${other}\`, which no row describes`,
        );
  const reach = new Map(
    [...folders.keys()]
      .filter((folder) => folder !== './')
      .map((folder) => [folder, reachable(folder, folders)]),
  );
  const circles = new Set();
  for (const [folder, others] of reach)
    if (others.has(folder))
      circles.add(
        [...others]
          .filter((other) => reach.get(other).has(folder))
          .sort()
          .join(', '),
      );
  for (const circle of circles)
    report(`"May import from" of ${set} makes a circle: ${circle}`);
}

// The longest listed folder that contains the file; `./` holds only files directly in src/.
const folderOf = (file, folders) => {
  if (!file.includes('/')) return folders.has('./') ? './' : undefined;
  return [...folders.keys()]
    .filter((folder) => file.startsWith(folder))
    .sort((a, b) => b.length - a.length)[0];
};

const isLoadCall = (node) =>
  ts.isCallExpression(node) &&
  (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === 'require'));
// Where a node names a module: import, export from, import(), require and `import('x').T`.
const moduleOf = (node) => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return node.moduleSpecifier;
  if (ts.isImportTypeNode(node)) return node.argument.literal;
  if (ts.isExternalModuleReference(node)) return node.expression;
  return isLoadCall(node) ? node.arguments[0] : undefined;
};
function specifiers(path) {
  const found = [];
  const visit = (node) => {
    const from = moduleOf(node);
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

const EXTENSIONS = '.ts .tsx .mts .cts .d.ts .js .jsx .mjs .cjs'.split(' ');

// The source file a relative specifier means: `.js` stands for `.ts`, a folder for its index.
function resolved(from, specifier, sources) {
  if (!/^\.\.?(\/|$)/.test(specifier)) return undefined;
  const path = posix.join(posix.dirname(from), specifier).replace(/\/$/, '');
  const stem = path.replace(/\.(js|jsx|mjs|cjs)$/, '');
  const base = path === '.' ? 'index' : `${path}/index`;
  return [path, stem, base]
    .flatMap((p) => [p, ...EXTENSIONS.map((extension) => p + extension)])
    .find((candidate) => sources.has(candidate));
}

function checkImports({ src, sources, folders, set }, file, report) {
  const own = folderOf(file, folders);
  const may = folders.get(own);
  for (const specifier of specifiers(join(src, file))) {
    const target = resolved(file, specifier, sources);
    if (!target) continue;
    if (TEST.test(target)) report(`${file} imports the test file ${target}`);
    if (may === undefined || may === 'every') continue;
    const other = folderOf(target, folders);
    if (other && other !== own && !may.has(other))
      report(
        `${file} imports ${target}, and the \`${own}\` row of ${set} does not allow \`${other}\``,
      );
  }
}

function checkUnit({ src, set, rows }, report) {
  const { folders, listed } = parseTables(rows, set, report);
  checkPermissions(folders, set, report);
  const sources = new Set(sourcesOf(src));
  const checked = [...sources].filter(
    (file) => !TEST.test(file) && !DECLARATION.test(file),
  );
  for (const [file, { notBuilt }] of listed) {
    if (!notBuilt && !sources.has(file))
      report(`${set} names ${file}, which does not exist`);
    if (notBuilt && sources.has(file))
      report(`${set} marks ${file} (not built), and it exists`);
  }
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

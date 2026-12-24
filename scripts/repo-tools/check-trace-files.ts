// Trace check rule 6: a set's file tables and the unit's source files name the same files, and a
// folder imports only from the folders its row allows. Part of check-trace.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import ts from 'typescript';

import { sectionRows, type Finding, type Row } from './check-trace-sections.ts';

type Report = (text: string) => void;
/** The folders a folder may import from. */
type Permission = ReadonlySet<string> | 'every';
type Folders = ReadonlyMap<string, Permission>;

const SOURCE = /\.([cm]?[tj]s|[tj]sx)$/;
const TEST = /\.(test|spec|integration)\.(ts|tsx|mts)$/;
const DECLARATION = /\.d(\.[^./]+)?\.[cm]?ts$/;

// Paths under src/, with `/` separators.
const sourcesOf = (src: string, under = ''): string[] =>
  !existsSync(join(src, under))
    ? []
    : readdirSync(join(src, under), { withFileTypes: true }).flatMap(
        (entry) => {
          const path = posix.join(under, entry.name);
          if (!entry.isDirectory()) {
            return SOURCE.test(path) ? [path] : [];
          }
          return entry.name === 'node_modules' ? [] : sourcesOf(src, path);
        },
      );

const unquoted = (cell: string): string => /^`([^`]*)`/.exec(cell)?.[1] ?? cell;
const mayImport = (cell: string): Permission =>
  cell === 'every folder'
    ? 'every'
    : new Set([...cell.matchAll(/`([^`]+)`/g)].map(([, name = '']) => name));

function parseTables(rows: readonly Row[], set: string, report: Report) {
  const folders = new Map<string, Permission>(); // by "db/" or "./"
  const listed = new Map<string, { notBuilt: boolean }>();
  for (const { cells, columns } of rows) {
    const [first = '', , third = ''] = cells;
    const name = unquoted(first);
    if (cells.length < columns || cells.includes('')) {
      report(`row ${name} of ${set} has an empty cell`);
    }
    if (name.endsWith('/')) {
      if (folders.has(name)) {
        report(`${set} describes ${name} in more than one row`);
      }
      folders.set(name, mayImport(third));
    } else if (name !== '') {
      if (listed.has(name)) {
        report(`${set} names ${name} in more than one row`);
      }
      listed.set(name, { notBuilt: first.includes('(not built)') });
    }
  }
  return { folders, listed };
}

// The folders a folder may import that the circle rule covers: `./` is outside it.
const permitted = (folder: string, folders: Folders): string[] => {
  const may = folders.get(folder) ?? new Set();
  return [...(may === 'every' ? folders.keys() : may)].filter(
    (other) => other !== folder && other !== './' && folders.has(other),
  );
};
const reachable = (start: string, folders: Folders): ReadonlySet<string> => {
  const seen = new Set(permitted(start, folders));
  for (const folder of seen)
  // a Set iterates what is added while it runs
  {
    for (const next of permitted(folder, folders)) {
      seen.add(next);
    }
  }
  return seen;
};

// Every folder named is described, and no folders may import each other, directly or not.
function checkPermissions(folders: Folders, set: string, report: Report): void {
  for (const [folder, may] of folders) {
    for (const other of may === 'every' ? [] : may) {
      if (!folders.has(other)) {
        report(
          `the \`${folder}\` row of ${set} allows \`${other}\`, which no row describes`,
        );
      }
    }
  }
  const reach = new Map(
    [...folders.keys()]
      .filter((folder) => folder !== './')
      .map((folder) => [folder, reachable(folder, folders)] as const),
  );
  const circles = new Set<string>();
  for (const [folder, others] of reach) {
    if (others.has(folder)) {
      circles.add(
        [...others]
          .filter((other) => reach.get(other)?.has(folder))
          .sort()
          .join(', '),
      );
    }
  }
  for (const circle of circles) {
    report(`"May import from" of ${set} makes a circle: ${circle}`);
  }
}

// The longest listed folder that contains the file; `./` holds only files directly in src/.
const folderOf = (file: string, folders: Folders): string | undefined => {
  if (!file.includes('/')) {
    return folders.has('./') ? './' : undefined;
  }
  return [...folders.keys()]
    .filter((folder) => file.startsWith(folder))
    .sort((a, b) => b.length - a.length)[0];
};

const isLoadCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) &&
  (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === 'require'));
// Where a node names a module: import, export from, import(), require and `import('x').T`.
const moduleOf = (node: ts.Node): ts.Node | undefined => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument)
      ? node.argument.literal
      : undefined;
  }
  if (ts.isExternalModuleReference(node)) {
    return node.expression;
  }
  return isLoadCall(node) ? node.arguments[0] : undefined;
};
function specifiers(path: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const from = moduleOf(node);
    if (from && ts.isStringLiteralLike(from)) {
      found.push(from.text);
    }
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
function resolved(
  from: string,
  specifier: string,
  sources: ReadonlySet<string>,
): string | undefined {
  if (!/^\.\.?(\/|$)/.test(specifier)) {
    return undefined;
  }
  const path = posix.join(posix.dirname(from), specifier).replace(/\/$/, '');
  const stem = path.replace(/\.(js|jsx|mjs|cjs)$/, '');
  const base = path === '.' ? 'index' : `${path}/index`;
  return [path, stem, base]
    .flatMap((p) => [p, ...EXTENSIONS.map((extension) => p + extension)])
    .find((candidate) => sources.has(candidate));
}

type Listed = Readonly<{
  src: string;
  /** The set's path, for the findings. */
  set: string;
  sources: ReadonlySet<string>;
  folders: Folders;
}>;

function checkImports(
  { src, sources, folders, set }: Listed,
  file: string,
  report: Report,
): void {
  const own = folderOf(file, folders);
  const may = own === undefined ? undefined : folders.get(own);
  for (const specifier of specifiers(join(src, file))) {
    const target = resolved(file, specifier, sources);
    if (!target) {
      continue;
    }
    if (TEST.test(target)) {
      report(`${file} imports the test file ${target}`);
    }
    if (may === undefined || may === 'every') {
      continue;
    }
    const other = folderOf(target, folders);
    if (other && other !== own && !may.has(other)) {
      report(
        `${file} imports ${target}, and the \`${String(own)}\` row of ${set} does not allow \`${other}\``,
      );
    }
  }
}

function checkUnit(
  { src, set, rows }: Readonly<{ src: string; set: string; rows: Row[] }>,
  report: Report,
): void {
  const { folders, listed } = parseTables(rows, set, report);
  checkPermissions(folders, set, report);
  const sources = new Set(sourcesOf(src));
  const checked = [...sources].filter(
    (file) => !TEST.test(file) && !DECLARATION.test(file),
  );
  for (const [file, { notBuilt }] of listed) {
    if (!notBuilt && !sources.has(file)) {
      report(`${set} names ${file}, which does not exist`);
    }
    if (notBuilt && sources.has(file)) {
      report(`${set} marks ${file} (not built), and it exists`);
    }
  }
  for (const file of checked) {
    if (!listed.has(file)) {
      report(`${file} has no row in ${set}`);
    }
    if (!folderOf(file, folders)) {
      report(`${file} is in no folder that ${set} describes`);
    }
    checkImports({ src, sources, folders, set }, file, report);
  }
}

export function fileListFindings({
  root,
  setFiles,
}: Readonly<{ root: string; setFiles: readonly string[] }>): Finding[] {
  const findings: Finding[] = [];
  for (const file of setFiles) {
    const unit = relative(root, dirname(file)) || '.';
    const rows = sectionRows(file, 'Files');
    if (!rows) {
      continue;
    }
    const report: Report = (text) => {
      findings.push({ unit, text });
    };
    const src = join(dirname(file), 'src');
    checkUnit({ src, set: relative(root, file), rows }, report);
  }
  return findings;
}

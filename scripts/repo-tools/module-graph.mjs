/**
 * The workspace checks dependency-cruiser cannot yet make; `pnpm lint:deps` runs it after
 * the native rules (`.dependency-cruiser.cjs`):
 *
 * - a workspace import must be declared: production source accepts only `dependencies` and
 *   `peerDependencies` (pnpm still resolves a devDependency or optionalDependency);
 * - workspaces form no cycle, in `dependencies` or in production runtime imports;
 * - no manifest depends on the retired contracts package;
 * - an unreadable manifest or source list fails the run.
 *
 * Remove the declaration check once native isolation refuses every undeclared case, and the
 * cycle checks once a native rule is proven on the collapsed package graph.
 */
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const RETIRED_CONTRACTS_PACKAGE = '@offscreen/contracts';
const MANIFEST_DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

/**
 * @typedef {{ directory: string, name: string, manifest: Record<string, any> }} PackageRecord
 * @typedef {{ path: string, text: string }} SourceRecord
 */

/**
 * @param {{ packages: PackageRecord[], sources: SourceRecord[] }} input
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function checkModuleGraph({ packages, sources }) {
  const errors = [];
  const warnings = [];
  const names = packages
    .map((item) => item.name)
    .sort((left, right) => right.length - left.length);
  const declared = [];
  for (const item of packages) {
    for (const field of MANIFEST_DEPENDENCY_FIELDS) {
      for (const name of Object.keys(item.manifest[field] ?? {})) {
        if (name === RETIRED_CONTRACTS_PACKAGE) {
          errors.push(
            `forbidden-retired-contracts-dependency ${item.name} depends on ${name} (${field})`,
          );
        }
        if (
          field === 'dependencies' &&
          name !== item.name &&
          names.includes(name)
        ) {
          declared.push([item.name, name]);
        }
      }
    }
  }

  const imported = [];
  for (const source of sources) {
    const owner = packages.find((item) =>
      source.path.startsWith(`${item.directory}/`),
    );
    if (!owner) continue;
    const production = !isTestSource(source.path);
    for (const { specifier, typeOnly, line } of collectSpecifiers(
      source.path,
      source.text,
    )) {
      const target = names.find(
        (name) => specifier === name || specifier.startsWith(`${name}/`),
      );
      if (!target || target === owner.name) continue;
      if (production && !typeOnly) imported.push([owner.name, target]);
      const declares = (field) => target in (owner.manifest[field] ?? {});
      if (declares('dependencies') || declares('peerDependencies')) continue;
      const found = `${source.path}:${line} ${specifier}`;
      if (production) errors.push(`undeclared-production-import ${found}`);
      else if (!declares('devDependencies')) {
        warnings.push(`undeclared-test-import ${found}`);
      }
    }
  }

  const nodes = packages.map((item) => item.name);
  for (const cycle of cycles(nodes, declared)) {
    errors.push(`package-dependency-cycle ${cycle.join(' → ')}`);
  }
  for (const cycle of cycles(nodes, imported)) {
    errors.push(`package-source-cycle ${cycle.join(' → ')}`);
  }
  return { errors: errors.sort(), warnings: warnings.sort() };
}

/**
 * Static, re-export and literal dynamic specifiers. A type-only import disappears before
 * execution, so it needs a declaration but forms no runtime cycle.
 *
 * @param {string} filePath
 * @param {string} text
 */
function collectSpecifiers(filePath, text) {
  const source = ts.createSourceFile(
    filePath,
    text,
    ts.ScriptTarget.ESNext,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = [];
  const add = (node, literal, typeOnly) =>
    found.push({
      specifier: literal.text,
      typeOnly,
      line:
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
    });
  const allTypeOnly = (elements) =>
    elements.length > 0 && elements.every((element) => element.isTypeOnly);
  function visit(node) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const typeOnly =
        clause?.isTypeOnly ||
        (!clause?.name &&
          bindings &&
          ts.isNamedImports(bindings) &&
          allTypeOnly(bindings.elements));
      add(node, node.moduleSpecifier, Boolean(typeOnly));
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.exportClause;
      const typeOnly =
        node.isTypeOnly ||
        (clause && ts.isNamedExports(clause) && allTypeOnly(clause.elements));
      add(node, node.moduleSpecifier, Boolean(typeOnly));
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      add(node, node.arguments[0], false);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

/**
 * Strongly connected components of two or more nodes (Tarjan), in a stable order.
 *
 * @param {string[]} nodes
 * @param {string[][]} edges
 */
function cycles(nodes, edges) {
  const next = new Map(nodes.map((node) => [node, []]));
  for (const [from, to] of edges) next.get(from).push(to);
  const indices = new Map();
  const low = new Map();
  const stack = [];
  const components = [];
  function connect(node) {
    indices.set(node, indices.size);
    low.set(node, indices.get(node));
    stack.push(node);
    for (const target of next.get(node)) {
      if (!indices.has(target)) {
        connect(target);
        low.set(node, Math.min(low.get(node), low.get(target)));
      } else if (stack.includes(target)) {
        low.set(node, Math.min(low.get(node), indices.get(target)));
      }
    }
    if (low.get(node) !== indices.get(node)) return;
    const component = stack.splice(stack.indexOf(node));
    if (component.length > 1) components.push(component.sort());
  }
  for (const node of [...nodes].sort()) {
    if (!indices.has(node)) connect(node);
  }
  return components.sort((left, right) =>
    left.join().localeCompare(right.join()),
  );
}

/** @param {string} file */
function isTestSource(file) {
  return (
    /\.(?:test|spec)\.tsx?$/u.test(file) || /\/(__tests__|tests?)\//u.test(file)
  );
}

/**
 * Throws on a missing workspace file, a nested pattern, or a malformed or nameless manifest.
 *
 * @param {string} root
 * @returns {PackageRecord[]}
 */
function loadPackages(root) {
  const parents = readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8')
    .split('\n')
    .map((line) => line.trim().replaceAll(/["']/g, ''))
    .filter((line) => line.startsWith('- ') && line.endsWith('/*'))
    .map((line) => line.slice(2, -2));
  const packages = [];
  for (const parent of parents) {
    if (parent.includes('*')) {
      throw new Error(`unsupported nested workspace pattern ${parent}/*`);
    }
    if (!existsSync(path.join(root, parent))) continue;
    for (const entry of readdirSync(path.join(root, parent), {
      withFileTypes: true,
    })) {
      const directory = `${parent}/${entry.name}`;
      const manifestPath = path.join(root, directory, 'package.json');
      if (!entry.isDirectory() || !existsSync(manifestPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (typeof manifest.name !== 'string') {
        throw new Error(`${directory}/package.json has no package name`);
      }
      if (packages.some((item) => item.name === manifest.name)) {
        throw new Error(`duplicate package name ${manifest.name}`);
      }
      packages.push({ directory, name: manifest.name, manifest });
    }
  }
  return packages;
}

/**
 * TypeScript under each workspace `src/`, tracked or not ignored. Throws without Git.
 *
 * @param {string} root
 * @param {PackageRecord[]} packages
 * @returns {SourceRecord[]}
 */
function loadSources(root, packages) {
  return execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\0')
    .filter(
      (file) =>
        /\.tsx?$/u.test(file) &&
        !file.endsWith('.d.ts') &&
        !/(^|\/)(dist|generated)\//u.test(file) &&
        packages.some((item) => file.startsWith(`${item.directory}/src/`)) &&
        // a deleted but unstaged file is still listed
        existsSync(path.join(root, file)),
    )
    .map((file) => ({
      path: file,
      text: readFileSync(path.join(root, file), 'utf8'),
    }));
}

/** Returns 1 on violations. A thrown error also ends the process nonzero. */
export function main(argv = process.argv.slice(2)) {
  const rootIndex = argv.indexOf('--root');
  const root =
    rootIndex >= 0
      ? argv[rootIndex + 1]
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const packages = loadPackages(root);
  const { errors, warnings } = checkModuleGraph({
    packages,
    sources: loadSources(root, packages),
  });
  for (const warning of warnings) console.log(`warn ${warning}`);
  for (const error of errors) console.log(`error ${error}`);
  console.log(
    `module-graph: ${errors.length} errors, ${warnings.length} warnings, ${packages.length} packages`,
  );
  return errors.length > 0 ? 1 : 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}

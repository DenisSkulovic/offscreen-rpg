import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import * as ts from 'typescript';
import { getNarrativeRelease } from '../src/narrative-v1/content.js';
import { prepareNarrative } from '../src/narrative-v1/prepare.js';
import { interpretNarrative } from '../src/narrative-v1/interpret.js';

const requireFromTest = createRequire(__filename);
// dist/test/*.js -> package root
const packageRoot = path.resolve(__dirname, '..', '..');
const narrativeDir = realpathSync(path.join(packageRoot, 'dist', 'src', 'narrative-v1'));
const SELF = '@offscreen/storyteller/narrative-v1';

type PublicModule = {
  getNarrativeRelease: unknown;
  prepareNarrative: unknown;
  interpretNarrative: unknown;
} & Record<string, unknown>;

function loadPublic(): PublicModule {
  return requireFromTest(SELF) as PublicModule;
}

test('narrative-v1 subpath resolves to the compiled index', () => {
  const resolved = realpathSync(requireFromTest.resolve(SELF));
  assert.equal(resolved, path.join(narrativeDir, 'index.js'));
});

test('narrative-v1 exposes exactly three runtime functions, identical to the tested modules', () => {
  const mod = loadPublic();
  assert.deepEqual(Object.keys(mod).sort(), [
    'getNarrativeRelease',
    'interpretNarrative',
    'prepareNarrative',
  ]);
  assert.strictEqual(mod.getNarrativeRelease, getNarrativeRelease);
  assert.strictEqual(mod.prepareNarrative, prepareNarrative);
  assert.strictEqual(mod.interpretNarrative, interpretNarrative);
});

test('public wrappers route null input to invalid-capture (supplemental routing negatives)', () => {
  const mod = loadPublic();
  const refused = { status: 'refused', code: 'invalid-capture' };
  assert.deepEqual((mod.getNarrativeRelease as (r: unknown) => unknown)(null), refused);
  assert.deepEqual((mod.prepareNarrative as (i: unknown) => unknown)(null), refused);
  assert.deepEqual(
    (mod.interpretNarrative as (a: unknown, b: unknown, c: unknown, d: unknown) => unknown)(
      null,
      null,
      null,
      null,
    ),
    refused,
  );
});

// Independent expectations: not derived from the manifest under test.
const expectedExports: Record<string, { types: string; default: string }> = {
  './providers/openrouter': {
    types: './dist/src/providers/openrouter.d.ts',
    default: './dist/src/providers/openrouter.js',
  },
  './providers/request-audit-fixtures': {
    types: './dist/src/providers/request-audit-fixtures.d.ts',
    default: './dist/src/providers/request-audit-fixtures.js',
  },
  './providers/writer-provider-authorization-policy': {
    types: './dist/src/providers/writer-provider-authorization-policy.d.ts',
    default: './dist/src/providers/writer-provider-authorization-policy.js',
  },
  './providers/writer-round-transport': {
    types: './dist/src/providers/writer-round-transport.d.ts',
    default: './dist/src/providers/writer-round-transport.js',
  },
  './narrative-v1': {
    types: './dist/src/narrative-v1/index.d.ts',
    default: './dist/src/narrative-v1/index.js',
  },
};

const retainedProviderSubpaths: Record<string, string> = {
  './providers/openrouter': 'providers/openrouter',
  './providers/request-audit-fixtures': 'providers/request-audit-fixtures',
  './providers/writer-provider-authorization-policy': 'providers/writer-provider-authorization-policy',
  './providers/writer-round-transport': 'providers/writer-round-transport',
};

const retiredSubpaths = [
  './profiles',
  './context',
  './context/story-retrieval',
  './context/creative-exploration',
  './tasks',
  './fixtures',
  './providers/evidence-lineage',
  './providers/evidence-lineage-fixtures',
  './providers/operation-trace',
  './providers/operation-trace-fixtures',
  './providers/model-route-capabilities',
  './providers/model-route-capability-fixtures',
  './providers/request-audit',
] as const;

test('manifest: exactly five exports, runtime deps and scripts pinned', () => {
  const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as {
    exports: Record<string, unknown>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    scripts: Record<string, string>;
  };
  assert.deepEqual(manifest.exports, expectedExports);
  assert.deepEqual(manifest.dependencies, {
    zod: '4.6.5',
    '@offscreen/story-interface': 'workspace:*',
  });
  assert.deepEqual(manifest.devDependencies, {
    '@offscreen/config': 'workspace:*',
    '@types/node': '22.20.3',
    typescript: '5.9.3',
  });
  assert.deepEqual(manifest.scripts, {
    build: 'tsc',
    typecheck: 'tsc --noEmit',
    test: 'node --test dist/test/*.test.js',
  });
});

test('retained provider subpaths resolve to their compiled files (resolution only, no loading)', () => {
  for (const [sub, target] of Object.entries(retainedProviderSubpaths)) {
    const resolved = realpathSync(requireFromTest.resolve(`@offscreen/storyteller/${sub.slice(2)}`));
    assert.equal(resolved, realpathSync(path.join(packageRoot, 'dist', 'src', `${target}.js`)), sub);
  }
});

test('retired subpaths reject resolution with ERR_PACKAGE_PATH_NOT_EXPORTED', () => {
  for (const sub of retiredSubpaths) {
    assert.throws(
      () => requireFromTest.resolve(`@offscreen/storyteller/${sub.slice(2)}`),
      (error: unknown) => {
        assert.ok(error instanceof Error && 'code' in error);
        return (error as NodeJS.ErrnoException).code === 'ERR_PACKAGE_PATH_NOT_EXPORTED';
      },
      sub,
    );
  }
});

const allowedExternals = new Set(['node:crypto', 'node:util', 'zod']);

function specifiersOf(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.JS,
  );
  const found: string[] = [];
  const literal = (node: ts.Expression | undefined, where: string): void => {
    assert.ok(
      node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)),
      `nonliteral module specifier in ${where}`,
    );
    found.push(node.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier !== undefined) literal(node.moduleSpecifier, file);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === 'require')
      ) {
        assert.equal(node.arguments.length, 1, `bad arity in ${file}`);
        literal(node.arguments[0], file);
      }
    } else if (ts.isExternalModuleReference(node)) {
      literal(node.expression, file);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test('compiled closure stays inside narrative-v1 with only crypto, util and zod leaves', () => {
  const entry = path.join(narrativeDir, 'index.js');
  const visited = new Set<string>();
  const externals = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (visited.has(file)) continue;
    visited.add(file);
    const fileRequire = createRequire(file);
    for (const spec of specifiersOf(file)) {
      if (spec.startsWith('./') || spec.startsWith('../')) {
        const resolved = realpathSync(fileRequire.resolve(spec));
        assert.ok(
          resolved.startsWith(narrativeDir + path.sep) && resolved.endsWith('.js'),
          `edge escapes narrative-v1: ${spec} in ${file}`,
        );
        queue.push(resolved);
      } else {
        assert.ok(allowedExternals.has(spec), `unexpected external edge ${spec} in ${file}`);
        externals.add(spec);
      }
    }
  }
  const names = new Set([...visited].map((f) => path.basename(f)));
  for (const required of ['index.js', 'content.js', 'prepare.js', 'interpret.js', 'contracts.js']) {
    assert.ok(names.has(required), `closure missing ${required}`);
  }
  assert.ok(visited.size >= 5);
  assert.ok(externals.has('zod') || externals.has('node:crypto'), 'external leaves not observed');
  for (const f of visited) assert.ok(!f.endsWith('.d.ts'));
});

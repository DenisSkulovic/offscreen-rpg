import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = join(testDir, '..');
const srcDir = join(packageDir, 'src');
const distDir = join(packageDir, 'dist');
const requireFromPkg = createRequire(join(packageDir, 'package.json'));
const ts = requireFromPkg('typescript');

const PUBLIC_EXPORTS = ['./contracts', './server', './persistence'];

const CONTRACTS_FORBIDDEN_SPECIFIERS = [
  /^node:/,
  /^node$/,
  /^@offscreen\/db(\/|$)/,
  /^@offscreen\/library\/server(\/|$)/,
  /^@offscreen\/library\/persistence(\/|$)/,
  /^@aws-sdk(\/|$)/,
  /^@smithy(\/|$)/,
  /^drizzle-orm(\/|$)/,
];

const CONTRACTS_FORBIDDEN_COMPILED = [
  'node:',
  '@offscreen/db',
  '@offscreen/library/server',
  '@offscreen/library/persistence',
  '@aws-sdk',
  '@smithy',
  'drizzle-orm',
];

const FIXTURE_TABLE_EXPORTS = [
  'fixtureAllocation',
  'fixtureOwner',
  'fixturePublisherPermission',
  'fixtureIntent',
  'fixtureCampaign',
  'fixtureOperation',
  'fixtureInvocation',
  'fixtureConsultation',
  'fixtureBody',
  'fixtureResult',
  'fixtureScene',
];

const IMPORT_REJECT =
  /ERR_PACKAGE_PATH_NOT_EXPORTED|Cannot find|ERR_MODULE_NOT_FOUND/;

async function walkTsFiles(root) {
  const out = [];
  async function visit(dir) {
    for (const name of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, name.name);
      if (name.isDirectory()) {
        await visit(full);
      } else if (name.name.endsWith('.ts')) {
        out.push(full);
      }
    }
  }
  await visit(root);
  return out;
}

function collectModuleSpecifiers(filePath, text) {
  const kind = filePath.endsWith('.ts')
    ? ts.ScriptKind.TS
    : ts.ScriptKind.JS;
  const sourceFile = ts.createSourceFile(
    filePath,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const specifiers = [];
  const visit = (node) => {
    if (
      ts.isImportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    }
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

async function collectCompiledClosure(entryDir) {
  const queue = [join(entryDir, 'index.js')];
  const seen = new Set();
  const external = new Set();
  while (queue.length > 0) {
    const filePath = queue.pop();
    if (seen.has(filePath)) continue;
    seen.add(filePath);
    const text = await readFile(filePath, 'utf8');
    for (const specifier of collectModuleSpecifiers(filePath, text)) {
      if (specifier.startsWith('.')) {
        const resolved = resolve(dirname(filePath), specifier);
        let candidate = resolved;
        if (!candidate.endsWith('.js')) candidate = `${candidate}.js`;
        if (!seen.has(candidate)) queue.push(candidate);
      } else {
        external.add(specifier);
      }
    }
  }
  return { seen, external };
}

describe('export closure', () => {
  it('package.json exports are exactly contracts, server, and persistence', async () => {
    const manifest = JSON.parse(
      await readFile(join(packageDir, 'package.json'), 'utf8'),
    );
    assert.deepEqual(Object.keys(manifest.exports).sort(), [...PUBLIC_EXPORTS].sort());
    for (const key of PUBLIC_EXPORTS) {
      const entry = manifest.exports[key];
      assert.ok(entry && typeof entry === 'object');
      assert.match(entry.default, /^\.\/dist\//);
      assert.doesNotMatch(key, /\*/);
    }
    assert.equal(manifest.exports['.'], undefined);
    assert.equal(manifest.exports['./*'], undefined);
  });

  it('allowed public subpath imports resolve after build', async () => {
    const contracts = await import('@offscreen/library/contracts');
    const server = await import('@offscreen/library/server');
    const persistence = await import('@offscreen/library/persistence');
    assert.ok(typeof contracts === 'object');
    assert.equal(typeof server.mutationCommitment, 'function');
    assert.ok(persistence.libraryScope);
  });

  it('contracts source imports stay portable', async () => {
    const files = await walkTsFiles(join(srcDir, 'contracts'));
    assert.ok(files.length > 0);
    for (const filePath of files) {
      const text = await readFile(filePath, 'utf8');
      for (const specifier of collectModuleSpecifiers(filePath, text)) {
        if (specifier.startsWith('.')) {
          const resolved = resolve(dirname(filePath), specifier);
          assert.ok(
            resolved.startsWith(join(srcDir, 'contracts')),
            `${relative(packageDir, filePath)} must not import outside contracts: ${specifier}`,
          );
          continue;
        }
        assert.ok(
          specifier === 'zod' || specifier.startsWith('zod/'),
          `${relative(packageDir, filePath)} unexpected import: ${specifier}`,
        );
        for (const rule of CONTRACTS_FORBIDDEN_SPECIFIERS) {
          assert.doesNotMatch(
            specifier,
            rule,
            `${relative(packageDir, filePath)} forbidden import ${specifier}`,
          );
        }
      }
    }
  });

  it('compiled contracts runtime closure has no forbidden imports', async () => {
    const { external } = await collectCompiledClosure(join(distDir, 'contracts'));
    assert.deepEqual([...external].sort(), ['zod']);
    for (const filePath of [...(await collectCompiledClosure(join(distDir, 'contracts'))).seen]) {
      const text = await readFile(filePath, 'utf8');
      for (const pattern of CONTRACTS_FORBIDDEN_COMPILED) {
        assert.doesNotMatch(
          text,
          new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
          `${relative(packageDir, filePath)} must not reference ${pattern}`,
        );
      }
    }
  });

  it('production src excludes the fixture route', async () => {
    const files = await walkTsFiles(srcDir);
    for (const filePath of files) {
      const text = await readFile(filePath, 'utf8');
      assert.doesNotMatch(
        text,
        /test\/fixtures|test-dist\/fixtures/,
        `${relative(packageDir, filePath)} must not reference fixture route`,
      );
      for (const specifier of collectModuleSpecifiers(filePath, text)) {
        assert.doesNotMatch(
          specifier,
          /(^|\/)fixtures(\/|$)/,
          `${relative(packageDir, filePath)} must not import fixture route: ${specifier}`,
        );
      }
    }
    const fixtureCfg = JSON.parse(
      await readFile(join(testDir, 'tsconfig.json'), 'utf8'),
    );
    assert.deepEqual(fixtureCfg.include, ['fixtures/**/*.ts']);
    await assert.rejects(
      () => stat(join(packageDir, 'src', 'fixtures')),
      /ENOENT/,
    );
  });

  it('forbidden package imports are rejected', async () => {
    await assert.rejects(() => import('@offscreen/library'), IMPORT_REJECT);
    await assert.rejects(
      () => import('@offscreen/library/src/server/identity-codec.ts'),
      IMPORT_REJECT,
    );
    await assert.rejects(
      () => import('@offscreen/library/dist/server/identity-codec.js'),
      IMPORT_REJECT,
    );
    await assert.rejects(
      () => import('@offscreen/library/contracts/private-leak'),
      IMPORT_REJECT,
    );
    await assert.rejects(
      () => import('@offscreen/library/test-dist/fixtures/schema.js'),
      IMPORT_REJECT,
    );
    await assert.rejects(
      () => import('@offscreen/library/test/fixtures/schema.ts'),
      IMPORT_REJECT,
    );
  });

  it('fixture tables are not exported from production persistence', async () => {
    const persistence = await import('@offscreen/library/persistence');
    const exportNames = Object.keys(persistence);
    for (const name of FIXTURE_TABLE_EXPORTS) {
      assert.equal(
        persistence[name],
        undefined,
        `persistence must not export fixture table ${name}`,
      );
      assert.ok(
        !exportNames.includes(name),
        `persistence export surface must not name ${name}`,
      );
    }
    for (const name of exportNames) {
      assert.ok(
        !name.startsWith('fixture'),
        `persistence must not export fixture symbol ${name}`,
      );
    }
  });
});
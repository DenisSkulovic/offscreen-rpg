import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const interfaceDir = path.join(root, 'packages/story-interface');
const pureDir = path.join(interfaceDir, 'src/narrative-campaign');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

const PURE_FILES = ['commands.ts', 'identity.ts', 'index.ts', 'receipts.ts', 'scene.ts'];
const PURE_NAMES = [
  'RECEIPT_MAX_BYTES', 'compareReceipt', 'isInt31', 'isOwnerId', 'isScalarString', 'isSequence', 'isSha256',
  'isUuidV4', 'parseCandidate', 'parseCollection', 'parseCollectionCursor', 'parseCurrent', 'parseDecision',
  'parseHistoricalScene', 'parseHistory', 'parseOffer', 'parseOpening', 'parseReceipt', 'parseRequestTuple',
  'parseScene', 'parseSceneMeta', 'projectReceipt', 'requestCanonical', 'requestTuple', 'utf8Length',
];

test('portable source and compiled inventory is exactly the five pure files', () => {
  assert.deepEqual(readdirSync(pureDir).sort(), PURE_FILES);
  const compiled = path.join(interfaceDir, 'dist/src/narrative-campaign');
  const js = readdirSync(compiled).filter((f) => f.endsWith('.js')).sort();
  assert.deepEqual(js, PURE_FILES.map((f) => f.replace(/\.ts$/, '.js')));
  assert.ok(existsSync(path.join(compiled, 'index.d.ts')));
});

test('manifests expose only the explicit selected exports', () => {
  const iface = readJson(path.join(interfaceDir, 'package.json'));
  assert.deepEqual(iface.exports['./narrative-campaign'], {
    types: './dist/src/narrative-campaign/index.d.ts',
    default: './dist/src/narrative-campaign/index.js',
  });
  const own = readJson(path.join(root, 'packages/domain/campaign-authority/package.json'));
  assert.deepEqual(Object.keys(own.exports).sort(), ['./persistence', './server']);
  for (const [name, manifest] of [['story-interface', iface], ['campaign-authority', own]]) {
    for (const key of Object.keys(manifest.exports)) {
      assert.notEqual(key, '.', `${name} root export`);
      assert.ok(!key.includes('*'), `${name} wildcard export ${key}`);
      assert.ok(!/contracts|fixture|native|custody|row/i.test(key), `${name} private export ${key}`);
    }
  }
  assert.ok(!('./contracts' in iface.exports));
  assert.ok(!own.dependencies['@offscreen/web']);
  assert.ok(!iface.dependencies['@offscreen/campaign-authority']);
});

test('pure sources import only local relative .js files and no ambient host globals', () => {
  const forbiddenGlobals = new Set(['Buffer', 'process', 'window', 'document', 'navigator', 'require', 'module',
    '__dirname', '__filename', 'global', 'localStorage', 'fetch']);
  const local = new Set(PURE_FILES.map((f) => `./${f.replace(/\.ts$/, '.js')}`));
  for (const file of PURE_FILES) {
    const source = ts.createSourceFile(file, readFileSync(path.join(pureDir, file), 'utf8'), ts.ScriptTarget.ES2022, true);
    const specifiers = [];
    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        specifiers.push(node.moduleSpecifier.text);
      } else if (ts.isImportEqualsDeclaration(node)) {
        specifiers.push('<import-equals>');
      } else if (ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
        specifiers.push('<dynamic>');
      } else if (ts.isImportTypeNode(node)) {
        specifiers.push('<import-type>');
      } else if (ts.isIdentifier(node)) {
        const parent = node.parent;
        const member = ts.isPropertyAccessExpression(parent) && parent.name === node;
        assert.ok(member || !forbiddenGlobals.has(node.text), `${file} uses ambient ${node.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    for (const spec of specifiers) assert.ok(local.has(spec) && spec !== `./${file.replace(/\.ts$/, '.js')}`, `${file}: ${spec}`);
  }
});

test('actual Node ESM named import of the public subpath exposes exactly the explicit barrel', async () => {
  const ns = await import('@offscreen/story-interface/narrative-campaign');
  assert.deepEqual(Object.keys(ns).filter((k) => k !== 'default' && k !== '__esModule' && k !== 'module.exports').sort(), PURE_NAMES);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { ${PURE_NAMES.join(', ')} } from '@offscreen/story-interface/narrative-campaign';
     console.log(JSON.stringify([${PURE_NAMES.join(', ')}].map((v) => typeof v)));`],
  { cwd: path.join(root, 'packages/domain/campaign-authority'), encoding: 'utf8', timeout: 30000 });
  assert.equal(child.status, 0, child.stderr);
  const kinds = JSON.parse(child.stdout);
  assert.equal(kinds.length, PURE_NAMES.length);
  assert.ok(kinds.every((k) => k === 'function' || k === 'number'));
});

// ---------------------------------------------------------------------------------------------
// Closed browser-target Vite probe (group PROOF §1 exact program)
// ---------------------------------------------------------------------------------------------

const PROBE_NAMES = ['parseOpening', 'parseDecision', 'requestCanonical', 'parseReceipt', 'compareReceipt',
  'parseCurrent', 'parseHistory', 'parseHistoricalScene', 'parseCollection', 'parseCollectionCursor',
  'isUuidV4', 'isSequence'];

const PROBE_PROGRAM = `
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
const specifier = '@offscreen/story-interface/narrative-campaign';
const resolved = fileURLToPath(import.meta.resolve(specifier));
const cut = Math.max(resolved.lastIndexOf('/'), resolved.lastIndexOf('\\\\'));
const directory = resolved.slice(0, cut + 1);
const pureCompiledDirectoryRegex = new RegExp('^' + directory.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&'));
const virtualId = 'virtual:d04-contract-probe';
const names = ${JSON.stringify(PROBE_NAMES)};
const probe = {
  name: 'd04-contract-probe',
  enforce: 'pre',
  resolveId(id) {
    if (id === virtualId) return '\\0' + virtualId;
    if (id === specifier) return resolved;
    return null;
  },
  load(id) {
    if (id === '\\0' + virtualId) return 'export { ' + names.join(', ') + ' } from ' + JSON.stringify(specifier) + ';';
    return null;
  },
};
const result = await build({
  root: process.cwd(),
  configFile: false,
  envFile: false,
  publicDir: false,
  logLevel: 'silent',
  plugins: [probe],
  build: {
    write: false,
    target: 'es2022',
    minify: false,
    commonjsOptions: { include: [/node_modules/, pureCompiledDirectoryRegex] },
    rollupOptions: {
      input: virtualId,
      preserveEntrySignatures: 'strict',
      output: { format: 'es', inlineDynamicImports: true },
    },
  },
});
const outputs = (Array.isArray(result) ? result : [result]).flatMap((entry) => entry.output);
process.stdout.write(JSON.stringify(outputs.map((item) => item.type === 'chunk'
  ? { type: 'chunk', fileName: item.fileName, code: item.code, exports: item.exports, imports: item.imports,
      dynamicImports: item.dynamicImports, implicitlyLoadedBefore: item.implicitlyLoadedBefore ?? [],
      moduleIds: Object.keys(item.modules) }
  : { type: 'asset', fileName: item.fileName })));
`;

const NODE_BUILTINS = new RegExp(`^(node:|(${require('node:module').builtinModules.filter((m) => !m.startsWith('_')).join('|').replace(/\//g, '\\/')})$)`);
const FORBIDDEN_ID = /__vite-browser-external|node:|drizzle-orm|\/node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?(pg|postgres|@neondatabase)\/|@offscreen\/(db|outbox|identity-persistence|campaign-authority|story-persistence)|packages\/domain\/campaign-authority|\/(server|persistence|fixture)\//;

test('closed browser-target Vite probe bundles the pure subpath into one portable chunk', async () => {
  const child = spawnSync('pnpm', ['--filter', '@offscreen/web', 'exec', 'node', '--input-type=module', '-e', PROBE_PROGRAM], {
    cwd: root, encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024,
  });
  assert.equal(child.error, undefined, String(child.error));
  assert.equal(child.status, 0, `${child.stderr}\n${child.stdout.slice(0, 2000)}`);
  const outputs = JSON.parse(child.stdout);
  assert.deepEqual(outputs.map((o) => o.type), ['chunk']);
  const [chunk] = outputs;
  assert.match(chunk.fileName, /\.js$/);
  assert.deepEqual(chunk.imports, []);
  assert.deepEqual(chunk.dynamicImports, []);
  assert.deepEqual(chunk.implicitlyLoadedBefore, []);
  assert.deepEqual([...chunk.exports].sort(), [...PROBE_NAMES].sort());
  for (const id of chunk.moduleIds) {
    assert.ok(!NODE_BUILTINS.test(id) && !FORBIDDEN_ID.test(id), `forbidden module ${id}`);
  }
  assert.ok(chunk.moduleIds.some((id) => id.endsWith('/narrative-campaign/scene.js')));
  assert.ok(!/\b(require|process|Buffer)\b\s*[(.]|from\s+['"]node:/.test(chunk.code.replace(/\/\/.*$/gm, '')));

  // Execute the emitted ES code with no server, app or network.
  const mod = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`);
  const K = 'aaaaaaaa-1111-4111-8111-11111111111a';
  const C = '22222222-2222-4222-9222-222222222222';
  const S = '3333333a-3333-4333-a333-33333333333a';
  const O = '44444444-4444-4444-b444-444444444444';
  const H = '5555555a-5555-4555-8555-55555555555a';
  const open = { kind: 'opening.v1', clientOperationId: K, source: { kind: 'prompt', prompt: 'p' } };
  assert.equal(mod.requestCanonical(open), '["narrative.request.v1","opening.v1",["prompt","p"],null]');
  const dec = { kind: 'decision.v1', clientOperationId: K, campaignId: C, expectedSequence: 3, sceneId: S, offerId: O, choiceId: H };
  assert.equal(mod.requestCanonical(dec), `["narrative.request.v1","decision.v1","${C}",3,"${S}","${O}","${H}"]`);
  assert.equal(mod.parseOpening({ ...open, extra: 1 }), null);
  assert.equal(mod.parseDecision({ ...dec, extra: 1 }), null);
  assert.equal(mod.parseOpening({ ...open, source: { kind: 'prompt', prompt: 'p', x: 1 } }), null);
  const receipt = { clientOperationId: K, kind: 'opening', campaignId: C, version: 4, state: 'published', reason: null,
    result: { sceneId: S, sequence: 1 } };
  assert.deepStrictEqual(mod.parseReceipt(receipt), receipt);
  assert.equal(mod.parseReceipt({ ...receipt, runId: 'private' }), null);
  assert.equal(mod.compareReceipt(null, receipt, { clientOperationId: K, kind: 'opening', campaignId: C, sequence: 1 }), 'accepted');
  const meta = { sceneId: S, sequence: 1, parentSceneId: null, title: 'T' };
  const hist = { campaignId: C, items: [meta], nextBefore: null };
  assert.deepStrictEqual(mod.parseHistory(hist), hist);
  assert.equal(mod.parseHistory({ ...hist, nextBefore: 1 }), null);
  const scene = { ...meta, paragraphs: ['p'], offer: { offerId: O, prompt: 'q', choices: [{ choiceId: H, label: 'a', description: null }] } };
  assert.equal(mod.parseHistoricalScene({ campaignId: C, scene, canChoose: true }), null);
  assert.ok(mod.parseHistoricalScene({ campaignId: C, scene, canChoose: false }));
  const current = { campaignId: C, viewVersion: 2, activeOperation: null, state: 'playable', scene, canChoose: true };
  assert.deepStrictEqual(mod.parseCurrent(current), current);
  assert.deepStrictEqual(mod.parseCollection({ items: [], next: null }), { items: [], next: null });
  const cursor = { createdAt: '2026-12-01T12:00:00.000Z', clientOperationId: K };
  assert.deepStrictEqual(mod.parseCollectionCursor(cursor), cursor);
  assert.equal(mod.parseCollectionCursor({ ...cursor, owner: 'o' }), null);
  assert.equal(mod.isUuidV4(K), true);
  assert.equal(mod.isUuidV4(K.toUpperCase()), false);
  assert.equal(mod.isSequence(2048), true);
  assert.equal(mod.isSequence(2049), false);
});

// ---------------------------------------------------------------------------------------------
// SQL-free graph checks with the unchanged module-graph checker
// ---------------------------------------------------------------------------------------------

const graph = await import(pathToFileURL(path.join(root, 'scripts/repo-tools/module-graph.mjs')).href);

function packageRecord(directory, name, exportsField, dependencies = {}, devDependencies = {}) {
  return { directory, name, manifest: { name, exports: exportsField, dependencies, devDependencies } };
}

test('real repository graph is usable and no SQL-free closure reaches campaign-authority/DB/SQL', () => {
  const report = graph.scanModuleGraph(root);
  assert.equal(report.availability === 'unavailable', false, JSON.stringify(report.errors));
  assert.notEqual(report.result, 'unavailable');
  assert.ok(report.packages.length > 0);
  const closure = report.errors.filter((e) => e.code === 'forbidden-sql-free-closure');
  assert.deepEqual(closure, []);
  const own = report.declaredEdges.filter((e) => e.from === '@offscreen/campaign-authority' && e.to === '@offscreen/story-interface');
  assert.ok(own.length > 0, 'declared campaign-authority -> story-interface edge');
  const reverse = report.declaredEdges.filter((e) =>
    e.to === '@offscreen/campaign-authority' && ['@offscreen/story-interface', '@offscreen/web'].includes(e.from));
  assert.deepEqual(reverse, []);
});

for (const from of ['@offscreen/story-interface', '@offscreen/web']) {
  test(`synthetic ${from} -> campaign-authority manifest edge is rejected as an SQL-free closure`, () => {
    const dependsOn = { [from]: { '@offscreen/campaign-authority': 'workspace:*' } };
    const report = graph.buildModuleGraph({
      baselineSha: 'd04-02',
      typescript: ts,
      packages: [
        packageRecord('apps/web', '@offscreen/web', { '.': './dist/index.js' }, dependsOn['@offscreen/web'] ?? {}),
        packageRecord('packages/story-interface', '@offscreen/story-interface',
          { './narrative-campaign': './dist/src/narrative-campaign/index.js' }, dependsOn['@offscreen/story-interface'] ?? {}),
        packageRecord('packages/domain/campaign-authority', '@offscreen/campaign-authority',
          { './server': './dist/server/index.js' }, { '@offscreen/db': 'workspace:*', 'drizzle-orm': '0.45.2' }),
        packageRecord('packages/db', '@offscreen/db', { '.': './dist/index.js' }, { 'drizzle-orm': '0.45.2' }),
      ],
      sources: [],
    });
    assert.ok(report.errors.some((e) => e.code === 'forbidden-sql-free-closure' && e.message.includes(from)),
      JSON.stringify(report.errors));
    assert.equal(report.result, 'fail');
  });
}

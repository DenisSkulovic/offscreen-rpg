import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const interfaceDir = path.join(root, 'packages/domain/campaign-contracts');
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
  const contracts = readJson(path.join(interfaceDir, 'package.json'));
  assert.deepEqual(contracts.exports['./narrative-campaign'], {
    types: './dist/src/narrative-campaign/index.d.ts',
    default: './dist/src/narrative-campaign/index.js',
  });
  const own = readJson(path.join(root, 'packages/domain/campaign-authority/package.json'));
  assert.deepEqual(Object.keys(own.exports).sort(), ['./persistence', './server']);
  for (const [name, manifest] of [['campaign-contracts', contracts], ['campaign-authority', own]]) {
    for (const key of Object.keys(manifest.exports)) {
      assert.notEqual(key, '.', `${name} root export`);
      assert.ok(!key.includes('*'), `${name} wildcard export ${key}`);
      assert.ok(!/contracts|fixture|native|custody|row/i.test(key), `${name} private export ${key}`);
    }
  }
  assert.ok(!('./contracts' in contracts.exports));
  assert.ok(!own.dependencies['@offscreen/web']);
  assert.ok(!contracts.dependencies['@offscreen/campaign-authority']);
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
  const ns = await import('@offscreen/campaign-contracts/narrative-campaign');
  assert.deepEqual(Object.keys(ns).filter((k) => k !== 'default' && k !== '__esModule' && k !== 'module.exports').sort(), PURE_NAMES);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { ${PURE_NAMES.join(', ')} } from '@offscreen/campaign-contracts/narrative-campaign';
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
const specifier = '@offscreen/campaign-contracts/narrative-campaign';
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
  const own = report.declaredEdges.filter((e) => e.from === '@offscreen/campaign-authority' && e.to === '@offscreen/campaign-contracts');
  assert.ok(own.length > 0, 'declared campaign-authority -> campaign-contracts edge');
  const reverse = report.declaredEdges.filter((e) =>
    e.to === '@offscreen/campaign-authority' && ['@offscreen/campaign-contracts', '@offscreen/web'].includes(e.from));
  assert.deepEqual(reverse, []);
});

for (const from of ['@offscreen/campaign-contracts', '@offscreen/web']) {
  test(`synthetic ${from} -> campaign-authority manifest edge is rejected as an SQL-free closure`, () => {
    const dependsOn = { [from]: { '@offscreen/campaign-authority': 'workspace:*' } };
    const report = graph.buildModuleGraph({
      baselineSha: 'd04-02',
      typescript: ts,
      packages: [
        packageRecord('apps/web', '@offscreen/web', { '.': './dist/index.js' }, dependsOn['@offscreen/web'] ?? {}),
        packageRecord('packages/domain/campaign-contracts', '@offscreen/campaign-contracts',
          { './narrative-campaign': './dist/src/narrative-campaign/index.js' }, dependsOn['@offscreen/campaign-contracts'] ?? {}),
        packageRecord('packages/domain/campaign-authority', '@offscreen/campaign-authority',
          { './server': './dist/server/index.js' }, { '@offscreen/db': 'workspace:*', 'drizzle-orm': '0.45.2' }),
        packageRecord('packages/foundation/db', '@offscreen/db', { '.': './dist/index.js' }, { 'drizzle-orm': '0.45.2' }),
      ],
      sources: [],
    });
    assert.ok(report.errors.some((e) => e.code === 'forbidden-sql-free-closure' && e.message.includes(from)),
      JSON.stringify(report.errors));
    assert.equal(report.result, 'fail');
  });
}

// ---------------------------------------------------------------------------------------------
// Change 17: full component registry/export/host absence and actual production import edges
// ---------------------------------------------------------------------------------------------

const ownDir = path.join(root, 'packages/domain/campaign-authority');
const srcDir = path.join(ownDir, 'src');

const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? walk(path.join(dir, entry.name), base) : [path.relative(base, path.join(dir, entry.name))]).sort();

const PRIVATE_NAMES = ['mintTxContext', 'PHASE_EDGES', 'OBSTRUCTION_EDGES', 'reserveRecovery', 'prepareRecoveryPublication',
  'publish', 'complete', 'dispatchEffect', 'admitOpening', 'recoveryFinalAdmit', 'casOperationTransition', 'casCampaignHead',
  'decodeOperationRow', 'decodeCampaignRow', 'decodeSceneRow', 'lookupOperationByClientKey', 'lookupOperationById',
  'lookupCampaignById', 'lookupSceneInCampaign', 'isLegalTransition', 'BYTE_LIMITS', 'CAMPAIGN_PROFILE'];

test('compiled server export keys are exactly the two service factories and no private name', async () => {
  const server = await import(pathToFileURL(path.join(ownDir, 'dist/server/index.js')).href);
  assert.deepEqual(Object.keys(server).sort(), ['createDriverService', 'createPlayerService']);
  assert.equal(typeof server.createPlayerService, 'function');
  assert.equal(typeof server.createDriverService, 'function');
  for (const name of PRIVATE_NAMES) assert.ok(!(name in server), `server leaks ${name}`);
  const declaration = readFileSync(path.join(ownDir, 'dist/server/index.d.ts'), 'utf8');
  for (const name of PRIVATE_NAMES) assert.ok(!new RegExp(`\\b${name}\\b`).test(declaration), `server declaration leaks ${name}`);
  assert.ok(!/export\s+\*/.test(declaration) && !/export\s+\*/.test(readFileSync(path.join(srcDir, 'server/index.ts'), 'utf8')));
});

test('compiled persistence export keys are exactly the three permanent tables and no fixture relation', async () => {
  const persistence = await import(pathToFileURL(path.join(ownDir, 'dist/persistence/index.js')).href);
  assert.deepEqual(Object.keys(persistence).sort(), ['narrativeCampaign', 'narrativeOperation', 'narrativeScene']);
  const { getTableConfig } = require('drizzle-orm/pg-core');
  const names = Object.values(persistence).map((table) => { const c = getTableConfig(table); return `${c.schema ?? 'public'}.${c.name}`; });
  assert.deepEqual(names.sort(), ['public.narrative_campaign', 'public.narrative_operation', 'public.narrative_scene']);
  const text = [...walk(path.join(ownDir, 'dist/persistence')).map((f) => readFileSync(path.join(ownDir, 'dist/persistence', f), 'utf8')),
    ...walk(path.join(ownDir, 'dist/server')).map((f) => readFileSync(path.join(ownDir, 'dist/server', f), 'utf8'))].join('\n');
  assert.ok(!/campaign_authority_fixture/.test(text), 'fixture schema in compiled output');
  assert.ok(!/pgSchema|pgTable\(\s*['"]fx_/.test(text), 'fixture relation declaration in compiled output');
  assert.ok(!/\bfx_[a-z_]+\b(?=['"`])/.test(readFileSync(path.join(ownDir, 'dist/persistence/schema.js'), 'utf8')));
});

test('package manifest exports exactly ./server and ./persistence with dist-only targets', () => {
  const own = readJson(path.join(ownDir, 'package.json'));
  assert.deepEqual(Object.keys(own.exports).sort(), ['./persistence', './server']);
  for (const [key, target] of Object.entries(own.exports)) {
    assert.deepEqual(Object.keys(target).sort(), ['default', 'types'], key);
    for (const value of Object.values(target)) assert.match(value, /^\.\/dist\/(server|persistence)\/index\.(js|d\.ts)$/, `${key}: ${value}`);
  }
  for (const field of ['main', 'module', 'types', 'bin', 'browser', 'imports']) assert.ok(!(field in own), `manifest ${field}`);
  assert.deepEqual(Object.keys(own.dependencies).sort(),
    ['@offscreen/campaign-contracts', '@offscreen/db', '@offscreen/identity-persistence', '@offscreen/outbox', 'drizzle-orm']);
  const tsconfig = readJson(path.join(ownDir, 'tsconfig.json'));
  assert.deepEqual(tsconfig.include, ['src/**/*.ts']);
  assert.ok(!existsSync(path.join(ownDir, 'dist/fixture')) && !existsSync(path.join(ownDir, 'dist/test')), 'fixture/test emitted');
  assert.ok(!walk(path.join(ownDir, 'dist')).some((f) => /fixture|test|native/i.test(f)), 'compiled fixture/test/native file');
});

// Single predicate shared by the real source scan and the forged-edge scratch negatives below.
const ALLOWED_BARE = {
  server: new Set(['node:async_hooks', 'node:crypto', 'node:util', 'drizzle-orm', 'drizzle-orm/pg-core', '@offscreen/db',
    '@offscreen/outbox/enqueue', '@offscreen/identity-persistence/auth', '@offscreen/campaign-contracts/narrative-campaign']),
  persistence: new Set(['drizzle-orm', 'drizzle-orm/pg-core', '@offscreen/identity-persistence/auth']),
};
const SERVER_TO_PERSISTENCE = new Set(['../persistence/index.js', '../persistence/columns.js']);

function importEdges(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
  const edges = [];
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) edges.push(node.moduleSpecifier.text);
    else if (ts.isImportEqualsDeclaration(node)) edges.push('<import-equals>');
    else if (ts.isImportTypeNode(node)) edges.push('<import-type>');
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) edges.push('<dynamic>');
    ts.forEachChild(node, visit);
  };
  visit(source);
  return edges;
}

/** Returns violation strings for every production import edge under `dir` (a src/ tree with server/ and persistence/). */
function scanProductionEdges(dir) {
  const violations = [];
  for (const rel of walk(dir)) {
    const area = rel.split(path.sep)[0];
    if (!rel.endsWith('.ts') || !(area in ALLOWED_BARE)) { violations.push(`${rel}: unexpected production file`); continue; }
    for (const spec of importEdges(rel, readFileSync(path.join(dir, rel), 'utf8'))) {
      if (spec.startsWith('<')) { violations.push(`${rel}: ${spec}`); continue; }
      if (spec.startsWith('.')) {
        const target = path.resolve(dir, path.dirname(rel), spec.replace(/\.js$/, '.ts'));
        const inside = path.relative(dir, target);
        if (!spec.endsWith('.js') || inside.startsWith('..') || !existsSync(target)) violations.push(`${rel}: unresolved relative ${spec}`);
        else if (/(^|[\\/])(test|fixtures?|native|relay)([\\/.]|$)/i.test(inside)) violations.push(`${rel}: private/test edge ${spec}`);
        else if (inside.split(path.sep)[0] === area) continue;
        else if (area === 'server' && SERVER_TO_PERSISTENCE.has(spec)) continue;
        else violations.push(`${rel}: undeclared cross-area edge ${spec}`);
        continue;
      }
      if (/^(\.\.\/)*(apps|tools|scripts)\//.test(spec) || /relay|native|fixture/i.test(spec)) violations.push(`${rel}: host/relay/fixture edge ${spec}`);
      else if (spec.startsWith('@offscreen/') && !ALLOWED_BARE[area].has(spec)) violations.push(`${rel}: forbidden workspace edge ${spec}`);
      else if (!ALLOWED_BARE[area].has(spec)) violations.push(`${rel}: undeclared external ${spec}`);
    }
  }
  return violations;
}

test('actual D04 production source edges are closed: only declared packages, the pure subpath and internal resolved files', () => {
  assert.deepEqual(scanProductionEdges(srcDir), []);
  const inventory = walk(srcDir);
  assert.ok(inventory.every((f) => /^(server|persistence)\/[a-z-]+\.ts$/.test(f)), inventory.join());
  const used = new Set(inventory.flatMap((f) => importEdges(f, readFileSync(path.join(srcDir, f), 'utf8'))));
  assert.ok(used.has('@offscreen/campaign-contracts/narrative-campaign'), 'server uses the pure subpath');
  assert.ok(![...used].some((s) => s === '@offscreen/story-interface' || /^@offscreen\/story-interface\//.test(s)));
  assert.ok(![...used].some((s) => s === '@offscreen/campaign-contracts' || /campaign-contracts\/(?!narrative-campaign$)/.test(s)));
  // Persistence never reaches the server; server reaches persistence only through index/columns.
  for (const f of inventory.filter((x) => x.startsWith('persistence/'))) {
    assert.ok(!importEdges(f, readFileSync(path.join(srcDir, f), 'utf8')).some((s) => s.includes('server')), f);
  }
  // The server's capture/digest uses the same pure named import, not a parallel encoder.
  const codec = readFileSync(path.join(srcDir, 'server/codec.ts'), 'utf8');
  assert.match(codec, /from '@offscreen\/campaign-contracts\/narrative-campaign'/);
  // The declared dependency set matches the actual workspace imports.
  const manifest = readJson(path.join(ownDir, 'package.json'));
  for (const spec of used) {
    const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (spec.startsWith('.') || spec.startsWith('node:')) continue;
    assert.ok(pkg in manifest.dependencies, `${spec} is not a declared dependency`);
  }
});

test('production edge predicate rejects forged edges in a scratch tree', () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'd04-edges-'));
  try {
    const make = (files) => {
      const dir = mkdtempSync(path.join(scratch, 't-'));
      for (const [rel, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); writeFileSync(path.join(dir, rel), text); }
      return dir;
    };
    const base = { 'persistence/index.ts': 'export {};\n', 'persistence/columns.ts': 'export {};\n', 'persistence/schema.ts': 'export {};\n' };
    assert.deepEqual(scanProductionEdges(make({ ...base, 'server/a.ts': "import { x } from '../persistence/index.js';\nexport const a = x;\n", 'server/b.ts': "import { a } from './a.js';\nexport { a };\n" })), []);
    const forged = {
      'test/fixture import': "import { f } from '../../test/fixture/seed.js';",
      'fixture bare': "import { f } from '@offscreen/campaign-authority/fixture';",
      'apps edge': "import { w } from '@offscreen/web';",
      'relay edge': "import { r } from '@offscreen/outbox/relay';",
      'D02 package': "import { d } from '@offscreen/document-versioning';",
      'D06 package': "import { d } from '@offscreen/story-persistence';",
      'story-interface root': "import { d } from '@offscreen/story-interface';",
      'story-interface other subpath': "import { d } from '@offscreen/story-interface/contracts';",
      'campaign-contracts root': "import { d } from '@offscreen/campaign-contracts';",
      'campaign-contracts other subpath': "import { d } from '@offscreen/campaign-contracts/stories';",
      'persistence internals': "import { d } from '../persistence/schema.js';",
      'unresolved relative': "import { d } from './missing.js';",
      'no .js suffix': "import { d } from './a';",
      'escaping path': "import { d } from '../../outside.js';",
      'undeclared external': "import pg from 'pg';",
      'dynamic import': "export const l = () => import('node:fs');",
      'require': "const r = require('node:fs');",
      'import type edge': "export type T = import('@offscreen/web').T;",
    };
    for (const [label, text] of Object.entries(forged)) {
      const dir = make({ ...base, 'server/a.ts': 'export const a = 1;\n', 'server/forged.ts': `${text}\n` });
      assert.ok(scanProductionEdges(dir).length > 0, `forged edge accepted: ${label}`);
    }
    const reverse = make({ ...base, 'server/a.ts': 'export const a = 1;\n', 'persistence/schema.ts': "import { a } from '../server/a.js';\nexport { a };\n" });
    assert.ok(scanProductionEdges(reverse).length > 0, 'persistence -> server accepted');
    assert.ok(scanProductionEdges(make({ ...base, 'fixture/x.ts': 'export {};\n' })).length > 0, 'extra production area accepted');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

// Registry and migration discriminators (private fixture relations stay out of every production surface).
const registryDir = path.join(root, 'tools/db-migrations/src/registry');

test('db-migrations registry exposes the three permanent tables only and no fixture relation', () => {
  const body = readFileSync(path.join(registryDir, 'campaign-authority.ts'), 'utf8');
  const source = ts.createSourceFile('campaign-authority.ts', body, ts.ScriptTarget.ES2022, true);
  const statements = source.statements;
  assert.equal(statements.length, 1);
  const [decl] = statements;
  assert.ok(ts.isExportDeclaration(decl) && !decl.isTypeOnly);
  assert.equal(decl.moduleSpecifier.text, '@offscreen/campaign-authority/persistence');
  assert.deepEqual(decl.exportClause.elements.map((e) => `${e.propertyName?.text ?? e.name.text}:${e.name.text}`).sort(),
    ['narrativeCampaign:narrativeCampaign', 'narrativeOperation:narrativeOperation', 'narrativeScene:narrativeScene']);
  for (const file of readdirSync(registryDir)) {
    const text = readFileSync(path.join(registryDir, file), 'utf8');
    assert.ok(!/\bfx_[a-z_]+|campaign_authority_fixture|campaign-authority\/(fixture|test|server)|test\/fixture/.test(text), `${file} references fixture/private surface`);
  }
  assert.match(readFileSync(path.join(registryDir, 'index.ts'), 'utf8'), /export \* from '\.\/campaign-authority\.js';/);
  assert.ok(!readdirSync(registryDir).some((f) => /fixture|fx/i.test(f)));
});

test('migration 0029_campaign_authority_e1 creates and references exactly the three permanent tables', () => {
  const sql = readFileSync(path.join(root, 'packages/foundation/db/migrations/0029_campaign_authority_e1.sql'), 'utf8');
  const created = [...sql.matchAll(/CREATE TABLE\s+"([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(created, ['narrative_campaign', 'narrative_operation', 'narrative_scene']);
  const own = new Set(created);
  const altered = [...sql.matchAll(/ALTER TABLE\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(altered.every((t) => own.has(t)), altered.join());
  const referenced = new Set([...sql.matchAll(/REFERENCES\s+"public"\."([^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...referenced].sort(), ['narrative_campaign', 'narrative_operation', 'narrative_scene', 'user']);
  const indexed = [...sql.matchAll(/CREATE (?:UNIQUE )?INDEX\s+"[^"]+"\s+ON\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(indexed.every((t) => own.has(t)), indexed.join());
  assert.ok(!/\bfx_|fixture|CREATE SCHEMA|CREATE (OR REPLACE )?(FUNCTION|TRIGGER|VIEW)|DROP |TRUNCATE|DELETE FROM|INSERT INTO|UPDATE "/i.test(sql));
  const journal = readJson(path.join(root, 'packages/foundation/db/migrations/meta/_journal.json'));
  assert.equal(journal.entries.filter((e) => e.tag === '0029_campaign_authority_e1').length, 1);
});

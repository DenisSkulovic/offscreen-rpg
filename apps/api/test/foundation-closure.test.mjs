import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const apiRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const foundation = path.join(apiRoot, 'dist', 'src', 'foundation');
const entries = [path.join(foundation, 'main.js'), path.join(foundation, 'health', 'probe.js')];
const foundationUrl = pathToFileURL(foundation).href + '/';
const distSrcUrl = pathToFileURL(path.join(apiRoot, 'dist', 'src')).href + '/';

// Packages that must never load in the foundation graph.
const FORBIDDEN_PACKAGES = [
  '@temporalio/worker',
  '@temporalio/workflow',
  '@temporalio/vercel-ai-sdk',
  '@ai-sdk',
  'ai',
  'better-auth',
  '@better-auth',
  'drizzle-orm',
  'drizzle-kit',
  'pg',
  'postgres',
  'ioredis',
  'redis',
  '@redis',
  '@aws-sdk',
  'aws-sdk',
  '@smithy',
  'openai',
  '@anthropic-ai',
];
const FORBIDDEN_WORKSPACE = [
  '/apps/agent-worker/',
  '/apps/web/',
  '/packages/platform/identity-persistence/',
];

const HOOK = `
import { appendFileSync } from 'node:fs';
let file;
export async function initialize(data) { file = data.file; }
export async function resolve(specifier, context, next) {
  const result = await next(specifier, context);
  appendFileSync(file, JSON.stringify({ parent: context.parentURL ?? null, url: result.url }) + '\\n');
  return result;
}
`;

/** Import entries in a fresh process and return every resolved (parent, url) edge. */
function trace(importUrls) {
  const dir = mkdtempSync(path.join(tmpdir(), 'closure-'));
  try {
    const file = path.join(dir, 'edges.jsonl');
    const hookUrl = 'data:text/javascript,' + encodeURIComponent(HOOK);
    const script = `
      import { register } from 'node:module';
      register(${JSON.stringify(hookUrl)}, { parentURL: 'file:///', data: { file: ${JSON.stringify(file)} } });
      for (const url of ${JSON.stringify(importUrls)}) await import(url);
    `;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: apiRoot,
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test' },
      timeout: 60_000,
    });
    assert.equal(child.status, 0, `child failed: ${child.stderr}`);
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const packageRegex = (name) => new RegExp(`/node_modules/${escape(name)}/`);

/** Violations of the foundation closure in a recorded resolution trace. */
function violations(edges) {
  const out = [];
  for (const { url } of edges) {
    // Legacy root: nothing under dist/src except the foundation tree.
    if (url.startsWith(distSrcUrl) && !url.startsWith(foundationUrl)) out.push(`legacy root: ${url}`);
    for (const name of FORBIDDEN_PACKAGES) if (packageRegex(name).test(url)) out.push(`${name}: ${url}`);
    for (const part of FORBIDDEN_WORKSPACE) if (url.includes(part)) out.push(`${part}: ${url}`);
  }
  return out;
}

test('compiled foundation entries exist', () => {
  for (const entry of entries) assert.equal(existsSync(entry), true, entry);
});

test('importing foundation main and health probe has no side effects and no forbidden edge', () => {
  const edges = trace(entries.map((e) => pathToFileURL(e).href));
  const urls = new Set(edges.map((e) => e.url));
  // The trace actually reached the entries and their module tree (not a vacuous pass).
  for (const entry of entries) assert.equal(urls.has(pathToFileURL(entry).href), true, entry);
  assert.equal(urls.has(pathToFileURL(path.join(foundation, 'lifecycle.js')).href), true);
  assert.ok(edges.length > 20);
  assert.deepEqual(violations(edges), []);
});

test('classifier discriminates legacy root, forbidden packages and workspace apps', () => {
  const at = (url) => violations([{ parent: foundationUrl + 'main.js', url }]);
  assert.equal(at(distSrcUrl + 'app.js').length, 1);
  assert.equal(at(distSrcUrl + 'modules/auth/auth.js').length > 0, true);
  assert.equal(at(foundationUrl + 'lifecycle.js').length, 0);
  assert.equal(at('file:///x/node_modules/.pnpm/pg@8/node_modules/pg/lib/index.js').length, 1);
  assert.equal(at('file:///x/node_modules/@temporalio/worker/lib/index.js').length, 1);
  assert.equal(at('file:///x/node_modules/@aws-sdk/client-s3/dist/index.js').length, 1);
  assert.equal(at('file:///x/apps/agent-worker/dist/main.js').length, 1);
  assert.equal(at('file:///x/node_modules/@temporalio/client/lib/index.js').length, 0);
});

test('pure developer profile entry never imports the Node client modules', () => {
  const profileEntry = createRequire(path.join(apiRoot, 'package.json')).resolve('@offscreen/storyteller-developer/profile');
  assert.equal(profileEntry.endsWith(path.join('dist', 'profile.js')), true);
  const edges = trace([pathToFileURL(profileEntry).href]);
  const loaded = edges.map((e) => e.url);
  assert.equal(loaded.includes(pathToFileURL(profileEntry).href), true);
  for (const name of ['client', 'client-primitives', 'http-mission']) {
    assert.equal(loaded.some((u) => u.endsWith(`/dist/${name}.js`)), false, name);
  }
  for (const name of ['@temporalio/client', '@temporalio/worker', '@temporalio/proto', '@temporalio/common']) {
    assert.equal(loaded.some((u) => packageRegex(name).test(u)), false, name);
  }
  const source = readFileSync(profileEntry, 'utf8');
  assert.equal(/from\s+['"]\.\/(?:client|client-primitives|http-mission)(?:\.js)?['"]/.test(source), false);
  assert.equal(/from\s+['"]@temporalio\//.test(source), false);
});

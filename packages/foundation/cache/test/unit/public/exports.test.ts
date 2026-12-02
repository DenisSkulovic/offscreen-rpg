import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

import {
  CacheOverloadError,
  createSingleFlight,
  type SingleFlight,
} from '@offscreen/cache/strategies';

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../..',
);

test('public strategies entry exports single-flight', async () => {
  const flight: SingleFlight<string> = createSingleFlight<string>({
    maxActiveKeys: 2,
    maxWaitersPerKey: 2,
  });

  const result = await flight.run('public', async () => 'ready');
  assert.equal(result.value, 'ready');
  assert.equal(result.coalesced, false);
  assert.equal(new CacheOverloadError().name, 'CacheOverloadError');
});

test('core sources do not reference the redis package', () => {
  const coreDir = path.join(packageRoot, 'src/core');
  assert.ok(existsSync(coreDir), 'expected core source directory');

  const sources = readdirSync(coreDir).filter((name) => name.endsWith('.ts'));
  assert.ok(sources.length > 0, 'expected at least one core source module');

  for (const fileName of sources) {
    const text = readFileSync(path.join(coreDir, fileName), 'utf8');
    assert.doesNotMatch(text, /\bfrom\s+['"]redis['"]/);
    assert.doesNotMatch(text, /\bimport\s*\(\s*['"]redis['"]\s*\)/);
    assert.doesNotMatch(text, /\bfrom\s+['"]@redis\//);
  }
});

test('public @offscreen/cache/core loads without redis resolution', () => {
  const coreImport = pathToFileURL(
    path.join(packageRoot, 'dist/core/index.js'),
  ).href;
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const deny = [
  /^redis$/,
  /^redis\\//,
  /^@redis\\//,
  new RegExp('redis-store\\\\.js$'),
  new RegExp('redis-connection\\\\.js$'),
];
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (deny.some((rule) => rule.test(specifier))) {
      throw new Error('redis boundary violated: ' + specifier);
    }
    return nextResolve(specifier, context);
  },
});

const coreHref = ${JSON.stringify(coreImport)};
const core = await import(coreHref);
if (typeof core.createFakeStore !== 'function') {
  throw new Error('missing createFakeStore export');
}
`,
    ],
    { timeout: 10_000, encoding: 'utf8' },
  );

  if (child.error) {
    assert.fail(child.error.message);
  }
  assert.equal(child.status, 0, child.stderr || child.stdout);
});
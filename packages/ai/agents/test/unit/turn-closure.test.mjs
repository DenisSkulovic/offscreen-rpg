// Specification test of AGT-69: loading the `./turn` entry resolves no Node built-in and no
// runtime module of ai, Zod, Mastra or Temporal. Node's own resolve hook records every module the
// import graph actually loads, in a child process so this test runner's modules do not interfere.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../dist/turn/index.js',
);

const probe = `
import { registerHooks } from 'node:module';
const loaded = [];
registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    loaded.push(result.url);
    return result;
  },
});
await import(${JSON.stringify(entry)});
process.stdout.write(JSON.stringify(loaded));
`;

test('AGT-69 the ./turn entry loads no Node built-in and no runtime code of ai, Zod, Mastra or Temporal', () => {
  const loaded = JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
      encoding: 'utf8',
    }),
  );
  assert.ok(loaded.some((url) => url.endsWith('/dist/turn/index.js')));
  for (const url of loaded) {
    assert.ok(!url.startsWith('node:'), `loads Node built-in ${url}`);
    assert.ok(
      !url.includes('/node_modules/'),
      `loads a package at runtime: ${url}`,
    );
    assert.ok(
      !/\/dist\/(tools\/|composition\/(compose|index)\.js)/.test(url),
      `reaches Node-side code: ${url}`,
    );
  }
});

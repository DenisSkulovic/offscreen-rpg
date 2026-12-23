// Specification test of AGT-69: loading the `./turn` entry resolves no Node built-in and no
// runtime module of ai, Zod, Mastra or Temporal. Node's own resolve hook records every module the
// import graph loads; nothing else in this process imports while it is registered.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const entry = new URL('../../dist/turn/index.js', import.meta.url).href;

test('AGT-69 the ./turn entry loads no Node built-in and no runtime code of ai, Zod, Mastra or Temporal', async () => {
  const loaded = [];
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      loaded.push(result.url);
      return result;
    },
  });
  try {
    await import(entry);
  } finally {
    hooks.deregister();
  }
  assert.ok(loaded.some((url) => url.endsWith('/dist/turn/index.js')));
  for (const url of loaded) {
    assert.ok(!url.startsWith('node:'), `loads Node built-in ${url}`);
    assert.ok(
      !url.includes('/node_modules/'),
      `loads a package at runtime: ${url}`,
    );
    assert.ok(
      !/\/dist\/(tools\/|composition\/(composition\.module|agent-bindings\.service|tool-descriptor\.mapper|index)\.js)/.test(
        url,
      ),
      `reaches Node-side code: ${url}`,
    );
  }
});

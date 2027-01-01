// Specification test of AGT-69: loading the `./turn` entry resolves no Node built-in and no
// runtime module of ai, Zod, Mastra or Temporal. Node's own resolve hook records every module the
// import graph loads; nothing else in this process imports while it is registered.
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { test } from 'vitest';

const load = createRequire(import.meta.url);

test('AGT-69 the ./turn entry loads no Node built-in and no runtime code of ai, Zod, Mastra or Temporal', () => {
  const loaded: string[] = [];
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      loaded.push(result.url);
      return result;
    },
  });
  try {
    // Node's own loader, which the hook sees; `import` here would go through Vite's.
    load('../../dist/src/turn/index.js');
  } finally {
    hooks.deregister();
  }
  assert.ok(loaded.some((url) => url.endsWith('/dist/src/turn/index.js')));
  for (const url of loaded) {
    assert.ok(!url.startsWith('node:'), `loads Node built-in ${url}`);
    assert.ok(
      !url.includes('/node_modules/'),
      `loads a package at runtime: ${url}`,
    );
    assert.ok(
      !/\/dist\/src\/(tools\/|composition\/(composition\.module|agent-bindings\.service|tool-descriptor\.mapper|index)\.js|turn\/turn-wording\.mapper\.js)/.test(
        url,
      ),
      `reaches Node-side code: ${url}`,
    );
  }
});

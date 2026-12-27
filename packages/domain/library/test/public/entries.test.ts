// Specification of LIB-29: what each built entry loads. Node's own resolve hook records it, so
// this file imports nothing of the package: a module already loaded is not resolved again.
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { test } from 'vitest';

const load = createRequire(import.meta.url);

/** Every module Node loads for one of the built entries. */
const loadedBy = (entry: string) => {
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
    load(entry);
  } finally {
    hooks.deregister();
  }
  return loaded;
};

// Agents and its model SDK. Zod and Mastra are no sign of it: Document Collections, whose rules
// `.` loads, brings both.
const ofAgents = (url: string) => /\/(ai\/agents|node_modules\/ai)\//.test(url);

test('LIB-29 loading `.` loads nothing of Agents, which `./agent-tools` does load', () => {
  const main = loadedBy('../../dist/src/index.js');
  const tools = loadedBy('../../dist/src/agent-tools/index.js');

  // Seeing the service shows that the hook saw what the entry imports, not a cached entry.
  assert.ok(
    main.some((url) => url.endsWith('/reading/library-reading.service.js')),
  );
  assert.deepEqual(main.filter(ofAgents), []);
  assert.ok(tools.some(ofAgents));
});

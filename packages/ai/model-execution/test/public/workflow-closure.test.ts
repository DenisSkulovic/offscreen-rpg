// Specification test of MEX-204: loading the built `./workflows` entry resolves no other file of
// this package and no runtime code beyond Temporal's Workflow library and what that one loads.
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { test } from 'vitest';

const load = createRequire(import.meta.url);

test('MEX-204 the ./workflows entry loads no runtime code but Temporal’s Workflow library', () => {
  const imported: { from: string | undefined; url: string }[] = [];
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      imported.push({ from: context.parentURL, url: result.url });
      return result;
    },
  });
  try {
    // Node's own loader, which the hook sees; `import` here would go through Vite's.
    load('@offscreen/model-execution/workflows');
  } finally {
    hooks.deregister();
  }
  const own = imported
    .map(({ url }) => url)
    .filter((url) => url.includes('/model-execution/dist/'));
  assert.deepEqual(
    own.map((url) => url.slice(url.indexOf('/dist/'))),
    ['/dist/src/worker/image-job.workflow.js'],
  );
  const direct = imported
    .filter(({ from }) => from?.endsWith('/image-job.workflow.js'))
    .map(({ url }) => url);
  assert.ok(direct.length > 0);
  for (const url of direct) {
    assert.ok(url.includes('/@temporalio/workflow/'), `loads ${url}`);
  }
});

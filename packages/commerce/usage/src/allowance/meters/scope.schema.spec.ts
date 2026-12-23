import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routePart, scopeInput } from './scope.schema.js';

test('USG-62 a scope names an item only with its source and provider', () => {
  const scope = (s: Record<string, string | null>) =>
    scopeInput.safeParse({ source: null, provider: null, item: null, ...s })
      .success;
  assert.equal(scope({}), true);
  assert.equal(scope({ provider: 'openrouter' }), true);
  assert.equal(
    scope({ source: 'llm', provider: 'openrouter', item: 'm' }),
    true,
  );
  assert.equal(scope({ source: 'llm', item: 'm' }), false);
  assert.equal(scope({ provider: 'openrouter', item: 'm' }), false);
});

test('USG-62 a route part never contains the scope key separator', () => {
  assert.equal(routePart.safeParse('openrouter').success, true);
  assert.equal(routePart.safeParse('open\u001frouter').success, false);
});

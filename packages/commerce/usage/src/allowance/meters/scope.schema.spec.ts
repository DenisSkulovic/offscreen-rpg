import { expect, test } from 'vitest';
import { routePart, scopeInput } from './scope.schema.js';

function makeScope(parts: Record<string, string | null> = {}) {
  return { source: null, provider: null, item: null, ...parts };
}

test.each([
  { of: 'everything', parts: {} },
  { of: 'a source', parts: { source: 'llm' } },
  { of: 'a provider', parts: { provider: 'openrouter' } },
  {
    of: 'a source and provider',
    parts: { source: 'llm', provider: 'openrouter' },
  },
  {
    of: 'a source, provider and item',
    parts: { source: 'llm', provider: 'openrouter', item: 'model-a' },
  },
])('USG-83 a scope of $of is accepted', ({ parts }) => {
  expect(scopeInput.safeParse(makeScope(parts)).success).toBe(true);
});

test.each([
  { lacks: 'its provider', parts: { source: 'llm' } },
  { lacks: 'its source', parts: { provider: 'openrouter' } },
  { lacks: 'both', parts: {} },
])(
  'USG-83 USG-84 a scope that names an item and lacks $lacks is refused',
  ({ parts }) => {
    const scope = makeScope({ ...parts, item: 'model-a' });

    expect(scopeInput.safeParse(scope).success).toBe(false);
  },
);

test('USG-271 a route part is accepted without the separator U+001F and refused with it', () => {
  expect(routePart.safeParse('openrouter').success).toBe(true);
  expect(routePart.safeParse('open\u001Frouter').success).toBe(false);
});

test.each([{ part: 'source' }, { part: 'provider' }, { part: 'item' }])(
  'USG-271 a scope whose $part holds the separator U+001F is refused',
  ({ part }) => {
    const route = { source: 'llm', provider: 'openrouter', item: 'model-a' };

    const scope = makeScope({ ...route, [part]: 'a\u001Fb' });

    expect(scopeInput.safeParse(scope).success).toBe(false);
  },
);

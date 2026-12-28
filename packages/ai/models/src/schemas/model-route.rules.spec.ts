import { expect, test } from 'vitest';
import { SETTINGS } from '../../test/fixtures/settings.js';
import { toModelRoute } from './model-route.rules.js';

test('MOD-182 the calls of a model are booked under llm, its supplier and its model, and carried out by its host', () => {
  expect(toModelRoute(SETTINGS)).toStrictEqual({
    source: 'llm',
    provider: 'openrouter',
    item: 'openai/gpt-4o-mini',
    host: 'openai',
  });
});

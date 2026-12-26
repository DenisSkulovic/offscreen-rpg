import { describe, expect, it } from 'vitest';
import { describeScope } from './scopes';

describe('describeScope', () => {
  it.each([
    [null, null, null, 'all spending'],
    ['llm', null, null, 'kind of usage llm'],
    [null, 'openrouter', null, 'supplier openrouter'],
    ['llm', 'openrouter', null, 'supplier openrouter for llm'],
    ['llm', 'openrouter', 'gpt', 'model gpt (llm via openrouter)'],
  ])(
    'ADW-48 ADW-49 words the scope %s, %s, %s',
    (source, provider, item, words) => {
      expect(describeScope({ source, provider, item })).toBe(words);
    },
  );
});

import { describe, expect, it } from 'vitest';
import { phaseText } from '../src/story-text';

describe('phaseText', () => {
  it.each([
    ['preparing', 'Preparing the story.'],
    ['writing', 'Writing.'],
    ['researching', 'Researching.'],
    ['awaiting_publication', 'Finishing the passage.'],
    ['held', 'The story is waiting.'],
    ['failed', 'Writing did not finish.'],
    ['completed', ''],
  ] as const)(
    'SPW-25 says only the %s phase the server reports',
    (phase, text) => {
      expect(phaseText(phase)).toBe(text);
    },
  );
});

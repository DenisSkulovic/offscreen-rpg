import { describe, expect, it } from 'vitest';
import { catalogue, profile } from '../test/fixtures/api';
import { describeWriter, isEdited } from './storyteller-choice';

const novelist = profile(1, 'Novelist');

describe('an edited storyteller prompt', () => {
  it('STW-47 is one that differs at all from the revision’s own text', () => {
    const own = novelist.instructions;
    expect(isEdited({ profile: novelist, prompt: own })).toBe(false);
    expect(isEdited({ profile: novelist, prompt: `${own} ` })).toBe(true);
  });
});

describe('who will write', () => {
  it('STW-43 STW-65 is the chosen Storyteller, and says that its text was edited', () => {
    const own = { profile: novelist, prompt: novelist.instructions };
    expect(describeWriter(undefined, own)).toBe('Storyteller: Novelist');
    expect(describeWriter(catalogue(), { ...own, prompt: 'Mine' })).toBe(
      'Storyteller: Novelist, prompt edited',
    );
  });

  it.each([
    ['listed', catalogue(2), 'Storyteller: Observer (default)'],
    ['not listed', catalogue(9), 'Storyteller: the default storyteller'],
    ['not read', undefined, 'Storyteller: the default storyteller'],
    [
      'unavailable',
      catalogue(null),
      'The default storyteller is unavailable; choose one to continue.',
    ],
  ])('STW-43 without a choice is the default, here %s', (_name, read, text) => {
    expect(describeWriter(read, undefined)).toBe(text);
  });
});

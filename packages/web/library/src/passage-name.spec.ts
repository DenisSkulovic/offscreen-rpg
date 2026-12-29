import { describe, expect, it } from 'vitest';
import { passageName } from './passage-name';

describe('passageName', () => {
  it('LW-41 calls passage 0 the setup, and every later one by its number', () => {
    expect(passageName(0)).toBe('Setup');
    expect(passageName(3)).toBe('Passage 3');
  });
});

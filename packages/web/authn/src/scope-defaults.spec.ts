import { describe, expect, it } from 'vitest';
import { scopeDefaults } from './scope-defaults';

describe('scopeDefaults', () => {
  it('AW-19 AW-20 hands every command the signal it stops on', () => {
    const { signal } = new AbortController();
    expect(scopeDefaults(signal).mutations?.meta).toEqual({ scope: signal });
  });
});

import { describe, expect, it } from 'vitest';
import { limit, modeUsage } from '../test/fixtures/usage';
import { accountLifetimeLimit } from './modes';

describe('spending modes', () => {
  it("ADW-8 ADW-12 takes only the account's lifetime limit over all spending as the one a change sets", () => {
    const own = limit('account', 'lifetime', '3');
    const oneSupplier = {
      ...own,
      scope: { source: null, provider: 'openrouter', item: null },
    };
    const others = [
      limit('platform', 'lifetime', '1'),
      limit('account', 'day', '1'),
      oneSupplier,
    ];
    const mode = modeUsage(null);
    expect(accountLifetimeLimit({ ...mode, limits: others })).toBeUndefined();
    expect(accountLifetimeLimit({ ...mode, limits: [...others, own] })).toEqual(
      own,
    );
  });
});

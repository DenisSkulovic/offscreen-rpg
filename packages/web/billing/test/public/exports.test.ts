import { describe, expect, it, vi } from 'vitest';
import * as browser from '@offscreen/billing-web';
import * as server from '@offscreen/billing-web/server';

vi.mock('server-only', () => ({}));

describe('public surface', () => {
  it('BLW-6 exports exactly the screen, the reading of its address and the server loader', () => {
    expect(Object.keys(browser).sort()).toEqual([
      'BillingScreen',
      'readBillingAddress',
    ]);
    expect(Object.keys(server)).toEqual(['loadBilling']);
  });
});

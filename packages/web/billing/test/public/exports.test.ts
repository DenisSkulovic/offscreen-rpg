import { describe, expect, it, vi } from 'vitest';
import * as browser from '@offscreen/billing-web';
import * as server from '@offscreen/billing-web/server';

vi.mock('server-only', () => ({}));

describe('public surface', () => {
  it('BLW-6 exports exactly the screen and the server loader', () => {
    expect(Object.keys(browser)).toEqual(['BillingScreen']);
    expect(Object.keys(server)).toEqual(['loadBilling']);
  });
});

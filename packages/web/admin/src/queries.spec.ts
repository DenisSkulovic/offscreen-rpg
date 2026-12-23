import {
  QueryClient,
  QueryObserver,
  focusManager,
} from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  onWrite,
  saved,
  ACCOUNT_FREEZE_WRITES,
  ALLOWANCE_WRITES,
  PLATFORM_FREEZE_WRITES,
} from '../test/fixtures/answers';
import { ACCOUNT_ID, OWNER_TAG } from '../test/fixtures/usage';
import { server } from '../test/server';
import { accountOptions, sendAllowance, sendFreeze } from './queries';

const allowance = {
  commandId: 'command-1',
  body: {
    mode: 'live' as const,
    accountId: ACCOUNT_ID,
    expectedVersion: '7',
    limitMicrousd: '12000000',
    reason: 'Test',
  },
};
const freeze = {
  commandId: 'command-2',
  body: { frozen: true, expectedVersion: null, reason: 'Stop' },
};

describe('change requests', () => {
  it('ADW-18 ADW-36 put each command, unchanged, at its own address under its ID', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const freezes = onWrite(ACCOUNT_FREEZE_WRITES, saved);
    const platform = onWrite(PLATFORM_FREEZE_WRITES, saved);
    await sendAllowance(OWNER_TAG, 'a/b', allowance);
    await sendFreeze(OWNER_TAG, 'u1', freeze);
    await sendFreeze(OWNER_TAG, null, freeze);
    expect(writes).toEqual([
      {
        path: '/api/admin/accounts/a%2Fb/usage/allowance/command-1',
        commandId: 'command-1',
        body: allowance.body,
      },
    ]);
    expect(freezes[0]?.path).toBe(
      '/api/admin/accounts/u1/usage/freeze/command-2',
    );
    expect(platform[0]?.path).toBe('/api/admin/freeze/command-2');
  });
});

describe('reads', () => {
  it('ADW-29 reads once: no retry after a failure and no refetch on focus', async () => {
    let reads = 0;
    server.use(
      http.get('*/api/admin/accounts/:userId', () => {
        reads += 1;
        return new HttpResponse(null, { status: 503 });
      }),
    );
    const client = new QueryClient();
    client.mount();
    const observer = new QueryObserver(client, accountOptions(OWNER_TAG, 'u1'));
    const failed = new Promise<void>((resolve) => {
      observer.subscribe((result) => {
        if (result.isError) {
          resolve();
        }
      });
    });
    await failed;
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    expect(client.isFetching()).toBe(0);
    expect(reads).toBe(1);
    focusManager.setFocused(undefined);
    client.unmount();
  });
});

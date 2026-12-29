import {
  InfiniteQueryObserver,
  QueryClient,
  QueryObserver,
  focusManager,
  onlineManager,
} from '@tanstack/react-query';
import { ApiError } from '@offscreen/web-http';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  onWrite,
  saved,
  ACCOUNT_FREEZE_WRITES,
  ALLOWANCE_WRITES,
  PLATFORM_FREEZE_WRITES,
} from '../test/fixtures/answers';
import {
  ACCOUNT_ID,
  OBSERVED,
  OWNER_TAG,
  summary,
  missingFreeze,
  usage,
} from '../test/fixtures/usage';
import { server } from '../test/server';
import {
  accountListOptions,
  accountOptions,
  accountFreezeOptions,
  accountUsageOptions,
  platformFreezeOptions,
  sendAllowance,
  sendFreeze,
  spendingPageOptions,
  usageAccountsOptions,
} from './queries';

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
  it('ADW-18 ADW-21 put each command, unchanged, at its own address under its ID', async () => {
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

  it('ADW-28 sends nothing once the session scope has ended', async () => {
    const writes = onWrite(ALLOWANCE_WRITES, saved);
    const freezes = onWrite(PLATFORM_FREEZE_WRITES, saved);
    const ended = AbortSignal.abort();
    await expect(
      sendAllowance(OWNER_TAG, 'u1', allowance, ended),
    ).rejects.toThrow();
    await expect(sendFreeze(OWNER_TAG, null, freeze, ended)).rejects.toThrow();
    expect([...writes, ...freezes]).toEqual([]);
  });
});

/** The paths asked, with their query strings, while every read is answered. */
function onReads() {
  const asked: string[] = [];
  server.use(
    http.get('*/api/admin/*', ({ request }) => {
      const url = new URL(request.url);
      asked.push(`${url.pathname}${url.search}`);
      return HttpResponse.json(answerTo(url.pathname));
    }),
  );
  return asked;
}

function answerTo(path: string) {
  const observedAt = OBSERVED;
  if (path.endsWith('/spending')) {
    return { status: 'page', observedAt, scopes: [], next: null };
  }
  if (path.endsWith('/usage')) {
    return usage();
  }
  if (path.endsWith('/usage/freeze')) {
    return missingFreeze();
  }
  if (path.endsWith('/freeze')) {
    return { freeze: null, observedAt };
  }
  if (path.endsWith('/usage-accounts')) {
    return { accounts: [], next: null, observedAt };
  }
  return path.endsWith('/accounts') ? { accounts: [], observedAt } : summary;
}

describe('reads', () => {
  it('ADW-3 ADW-6 ADW-34 ADW-42 ADW-63 ADW-85 ask each read at its own address', async () => {
    const asked = onReads();
    const client = new QueryClient();
    await client.query(accountListOptions(OWNER_TAG));
    await client.query(accountOptions(OWNER_TAG, 'a/b'));
    await client.query(accountUsageOptions(OWNER_TAG, 'a/b'));
    await client.query(platformFreezeOptions(OWNER_TAG));
    await client.query(accountFreezeOptions(OWNER_TAG, 'a/b'));
    expect(asked).toEqual([
      '/api/admin/accounts',
      '/api/admin/accounts/a%2Fb',
      '/api/admin/accounts/a%2Fb/usage',
      '/api/admin/freeze',
      '/api/admin/accounts/a%2Fb/usage/freeze',
    ]);
  });

  it('ADW-43 asks the first page of Usage accounts, and the next after the user it names', async () => {
    const asked = onReads();
    const client = new QueryClient();
    await client.query(usageAccountsOptions(OWNER_TAG, null));
    await client.query(
      usageAccountsOptions(OWNER_TAG, {
        spentTodayMicrousd: '7',
        userId: 'a b&c',
      }),
    );
    expect(asked).toEqual([
      '/api/admin/usage-accounts',
      '/api/admin/usage-accounts?cursor=%7B%22spentTodayMicrousd%22%3A%227%22%2C%22userId%22%3A%22a+b%26c%22%7D',
    ]);
  });

  it("ADW-49 asks a mode's next spending after the scope the page before named", async () => {
    const asked = onReads();
    const after = { source: 'llm', provider: 'openrouter', item: null };
    const spending = { scopes: [], next: after };
    await new InfiniteQueryObserver(
      new QueryClient(),
      spendingPageOptions({
        ownerTag: OWNER_TAG,
        targetUserId: 'u1',
        mode: 'live',
        observedAt: OBSERVED,
        usage: { ...usage().modes.live, spending },
      }),
    ).fetchNextPage();
    const url = new URL(asked[0] ?? '', 'http://localhost');
    expect(url.pathname).toBe('/api/admin/accounts/u1/usage/spending');
    expect(url.searchParams.get('mode')).toBe('live');
    expect(JSON.parse(url.searchParams.get('cursor') ?? '')).toEqual(after);
  });

  it('ADW-31 refuses an answer that does not fit its schema', async () => {
    server.use(
      http.get('*/api/admin/accounts', () =>
        HttpResponse.json({ accounts: 'all' }),
      ),
    );
    await expect(
      new QueryClient().query(accountListOptions(OWNER_TAG)),
    ).rejects.toThrow();
  });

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

  it('ADW-75 forgets what it read once the page that showed it is gone', async () => {
    server.use(
      http.get('*/api/admin/accounts/:userId/usage', () =>
        HttpResponse.json(usage()),
      ),
    );
    const client = new QueryClient();
    const options = accountUsageOptions(OWNER_TAG, 'u1');
    const leave = new QueryObserver(client, options).subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(client.getQueryData(options.queryKey)).toBeDefined();
    });
    leave();
    await vi.waitFor(() => {
      expect(client.getQueryCache().getAll()).toEqual([]);
    });
  });
});

describe('offline', () => {
  beforeEach(() => {
    onlineManager.setOnline(false);
    server.use(http.get('*/api/admin/*', () => HttpResponse.error()));
  });
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  const client = new QueryClient();
  it.each([
    ['the account list', () => client.query(accountListOptions(OWNER_TAG))],
    ['an account', () => client.query(accountOptions(OWNER_TAG, 'u1'))],
    ['its Usage', () => client.query(accountUsageOptions(OWNER_TAG, 'u1'))],
    [
      'the Usage accounts',
      () => client.query(usageAccountsOptions(OWNER_TAG, null)),
    ],
    [
      'the platform freeze',
      () => client.query(platformFreezeOptions(OWNER_TAG)),
    ],
  ])(
    'ADW-29 a read of %s fails at once and does not wait for a reconnect',
    async (_, read) => {
      await expect(read()).rejects.toBeInstanceOf(ApiError);
    },
  );
});

import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
} from '@tanstack/react-query';
import {
  accountFreezeSchema,
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  adminProblemSchema,
  allowanceReceiptSchema,
  freezeReceiptSchema,
  platformFreezeSchema,
  spendingPageSchema,
  usageAccountsSchema,
  type AccountPosition,
  type Mode,
  type ModeUsage,
  type SetAllowance,
  type SetFreeze,
  type SetPlatformFreeze,
  type UsageScope,
} from '@offscreen/admin/schemas';
import { requestJson, type JsonParser } from '@offscreen/web-http';

/*
 * Every read is audited by the server, so nothing is fetched unless the screen is opened or
 * the reader asks: no retry, no refetch behind their back, nothing kept after leaving.
 */
const ON_REQUEST_ONLY = {
  retry: false,
  staleTime: Infinity,
  gcTime: 0,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  // Offline a read fails at once: a paused one would be sent at the reconnect (ADW-29).
  networkMode: 'always',
} as const;

function get<T>(
  path: string,
  schema: JsonParser<T>,
  ownerTag: string,
  signal: AbortSignal,
): Promise<T> {
  return requestJson({
    path,
    ownerTag,
    signal,
    schema,
    problemSchema: adminProblemSchema,
  });
}

interface Put<T> {
  path: string;
  command: { commandId: string; body: unknown };
  schema: JsonParser<T>;
  ownerTag: string;
  signal: AbortSignal | undefined;
}

/** Puts one command at its own address, under its ID. */
const put = <T>({ path, command, signal, ...request }: Put<T>): Promise<T> =>
  requestJson({
    ...request,
    path: `${path}/${encodeURIComponent(command.commandId)}`,
    method: 'PUT',
    body: command.body,
    problemSchema: adminProblemSchema,
    ...(signal && { signal }),
  });

const accountPath = (userId: string) =>
  `/api/admin/accounts/${encodeURIComponent(userId)}`;

export function accountListOptions(ownerTag: string) {
  return queryOptions({
    queryKey: ['admin', ownerTag, 'accounts'],
    queryFn: ({ signal }) =>
      get('/api/admin/accounts', adminAccountsSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

export function accountOptions(ownerTag: string, userId: string) {
  return queryOptions({
    queryKey: ['admin', ownerTag, 'account', userId],
    queryFn: ({ signal }) =>
      get(accountPath(userId), adminAccountSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

/**
 * What one account may spend and whether it is stopped: the prefix of both reads. The summary
 * is not under it, so reading these again asks for no name.
 */
export const accountMoneyKey = (ownerTag: string, userId: string) =>
  ['admin', ownerTag, 'account', userId, 'money'] as const;

/** The freeze by itself: no figure is read with it (ADW-85). */
export function accountFreezeOptions(ownerTag: string, userId: string) {
  return queryOptions({
    queryKey: [...accountMoneyKey(ownerTag, userId), 'freeze'],
    queryFn: ({ signal }) =>
      get(
        `${accountPath(userId)}/usage/freeze`,
        accountFreezeSchema,
        ownerTag,
        signal,
      ),
    ...ON_REQUEST_ONLY,
  });
}

export function accountUsageOptions(ownerTag: string, userId: string) {
  return queryOptions({
    queryKey: [...accountMoneyKey(ownerTag, userId), 'usage'],
    queryFn: ({ signal }) =>
      get(`${accountPath(userId)}/usage`, accountUsageSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

/** One page of Usage's account records, after the place the previous page named as `next`. */
export function usageAccountsOptions(
  ownerTag: string,
  after: AccountPosition | null,
) {
  return queryOptions({
    queryKey: ['admin', ownerTag, 'usage-accounts', after],
    queryFn: ({ signal }) => {
      const query =
        after === null
          ? ''
          : `?${new URLSearchParams({ cursor: JSON.stringify(after) }).toString()}`;
      const path = `/api/admin/usage-accounts${query}`;
      return get(path, usageAccountsSchema, ownerTag, signal);
    },
    placeholderData: keepPreviousData,
    ...ON_REQUEST_ONLY,
  });
}

export function platformFreezeOptions(ownerTag: string) {
  return queryOptions({
    queryKey: ['admin', ownerTag, 'platform-freeze'],
    queryFn: ({ signal }) =>
      get('/api/admin/freeze', platformFreezeSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

/** A mode's spending pages: the first came with the figures, the others are read on request. */
export function spendingPageOptions({
  ownerTag,
  targetUserId,
  mode,
  usage,
  observedAt,
}: {
  ownerTag: string;
  targetUserId: string;
  mode: Mode;
  usage: ModeUsage;
  /** Of the figures: pages of another read never join these. */
  observedAt: string;
}) {
  const first = usage.spending;
  return infiniteQueryOptions({
    // Not under the account's key: reading the figures again starts its own pages.
    queryKey: [
      'admin',
      ownerTag,
      'spending',
      targetUserId,
      mode,
      observedAt,
      first,
    ],
    queryFn: async ({ pageParam, signal }) => {
      if (pageParam === null) {
        return first;
      }
      const cursor = JSON.stringify(pageParam);
      const query = new URLSearchParams({ mode, cursor }).toString();
      const page = await get(
        `${accountPath(targetUserId)}/usage/spending?${query}`,
        spendingPageSchema,
        ownerTag,
        signal,
      );
      if (page.status !== 'page') {
        throw new Error('spending page not read');
      }
      return page;
    },
    initialPageParam: null as UsageScope | null,
    initialData: { pages: [first], pageParams: [null] },
    getNextPageParam: (page) => page.next,
    ...ON_REQUEST_ONLY,
  });
}

/** One intended change. A retry sends exactly this again, with the same ID. */
export interface AllowanceCommand {
  commandId: string;
  body: SetAllowance;
}

export const sendAllowance = (
  ownerTag: string,
  userId: string,
  command: AllowanceCommand,
  signal?: AbortSignal,
) =>
  put({
    path: `${accountPath(userId)}/usage/allowance`,
    command,
    schema: allowanceReceiptSchema,
    ownerTag,
    signal,
  });

/** One intended freeze or unfreeze, of an account or (without one) of the platform. */
export interface FreezeCommand {
  commandId: string;
  body: SetFreeze | SetPlatformFreeze;
}

export const sendFreeze = (
  ownerTag: string,
  userId: string | null,
  command: FreezeCommand,
  signal?: AbortSignal,
) =>
  put({
    path:
      userId === null
        ? '/api/admin/freeze'
        : `${accountPath(userId)}/usage/freeze`,
    command,
    schema: freezeReceiptSchema,
    ownerTag,
    signal,
  });

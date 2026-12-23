import { queryOptions } from '@tanstack/react-query';
import {
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  adminProblemSchema,
  allowanceReceiptSchema,
  freezeReceiptSchema,
  platformFreezeSchema,
  spendingPageSchema,
  usageAccountsSchema,
  type Mode,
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

export function accountUsageOptions(ownerTag: string, userId: string) {
  return queryOptions({
    queryKey: ['admin', ownerTag, 'account', userId, 'usage'],
    queryFn: ({ signal }) =>
      get(`${accountPath(userId)}/usage`, accountUsageSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

/** One page of Usage's account records, after the user the previous page named as `next`. */
export function usageAccountsOptions(ownerTag: string, after: string | null) {
  return queryOptions({
    queryKey: ['admin', ownerTag, 'usage-accounts', after],
    queryFn: ({ signal }) => {
      const query =
        after === null
          ? ''
          : `?${new URLSearchParams({ cursor: after }).toString()}`;
      const path = `/api/admin/usage-accounts${query}`;
      return get(path, usageAccountsSchema, ownerTag, signal);
    },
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

/** One intended freeze or unfreeze, of an account or (without one) of the platform. */
export interface FreezeCommand {
  commandId: string;
  body: SetFreeze | SetPlatformFreeze;
}

export function sendFreeze(
  ownerTag: string,
  userId: string | null,
  { commandId, body }: FreezeCommand,
) {
  const scope = userId === null ? '/api/admin' : `${accountPath(userId)}/usage`;
  return requestJson({
    path: `${scope}/freeze/${encodeURIComponent(commandId)}`,
    method: 'PUT',
    body,
    ownerTag,
    schema: freezeReceiptSchema,
    problemSchema: adminProblemSchema,
  });
}

/** The page of one mode's spending after the scope the previous page named as `next`. */
export function readSpendingPage(
  ownerTag: string,
  userId: string,
  mode: Mode,
  after: UsageScope,
) {
  const query = new URLSearchParams({ mode, cursor: JSON.stringify(after) });
  return requestJson({
    path: `${accountPath(userId)}/usage/spending?${query.toString()}`,
    ownerTag,
    schema: spendingPageSchema,
    problemSchema: adminProblemSchema,
  });
}

/** One intended change. A retry sends exactly this again, with the same ID. */
export interface AllowanceCommand {
  commandId: string;
  body: SetAllowance;
}

export function sendAllowance(
  ownerTag: string,
  userId: string,
  { commandId, body }: AllowanceCommand,
) {
  return requestJson({
    path: `${accountPath(userId)}/usage/allowance/${encodeURIComponent(commandId)}`,
    method: 'PUT',
    body,
    ownerTag,
    schema: allowanceReceiptSchema,
    problemSchema: adminProblemSchema,
  });
}

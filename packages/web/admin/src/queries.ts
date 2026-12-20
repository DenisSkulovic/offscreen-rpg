import { queryOptions } from '@tanstack/react-query';
import {
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  adminProblemSchema,
  allowanceReceiptSchema,
  spendingPageSchema,
  type Mode,
  type SetAllowance,
  type UsageScope,
} from '@offscreen/admin/schemas';
import { ApiError, requestJson, type JsonParser } from '@offscreen/web-http';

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

/** The page of one mode's spending after the scope the previous page named as `next`. */
export function readSpendingPage(
  ownerTag: string,
  userId: string,
  mode: Mode,
  after: UsageScope,
) {
  const query = new URLSearchParams({ mode, after: JSON.stringify(after) });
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

/** The reader has no access, or the account is not there. The server does not say which. */
export const isNotAvailable = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

/* Admin's definite refusals: each means nothing was written. */
const NOT_SAVED: Partial<Record<string, string>> = {
  '409 allowance_revision_mismatch':
    'the limit changed after you read it. Check the refreshed figures and submit again.',
  '409 allowance_command_conflict':
    'this change ID already belongs to a different change. Check the refreshed figures and submit again.',
  '409 allowance_unavailable':
    "the limit cannot be changed as submitted (the Usage account is not this user's). Check the refreshed figures and submit again.",
  '400 invalid_request': 'the server rejected the request as invalid.',
  '404 not_available':
    'this account cannot be changed under your current grants. Check the refreshed figures.',
  '503 unavailable':
    'the limit could not be changed right now. Check the refreshed figures and submit again.',
};

/**
 * Why the server certainly saved nothing, or undefined. The caller names the mode. Every other
 * failure (lost response, timeout, `outcome_unknown`, an unreadable success) may follow a saved change.
 */
export function notSavedReason(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) {
    return undefined;
  }
  return NOT_SAVED[`${String(error.status)} ${error.code}`];
}

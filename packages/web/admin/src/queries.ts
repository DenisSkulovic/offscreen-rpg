import { queryOptions } from '@tanstack/react-query';
import {
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  adminProblemSchema,
  allowanceReceiptSchema,
  type SetAllowance,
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
    queryKey: [ownerTag, 'admin', 'accounts'],
    queryFn: ({ signal }) =>
      get('/api/admin/accounts', adminAccountsSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

export function accountOptions(ownerTag: string, userId: string) {
  return queryOptions({
    queryKey: [ownerTag, 'admin', 'account', userId],
    queryFn: ({ signal }) =>
      get(accountPath(userId), adminAccountSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

export function accountUsageOptions(ownerTag: string, userId: string) {
  return queryOptions({
    queryKey: [ownerTag, 'admin', 'usage', userId],
    queryFn: ({ signal }) =>
      get(`${accountPath(userId)}/usage`, accountUsageSchema, ownerTag, signal),
    ...ON_REQUEST_ONLY,
  });
}

/**
 * One intended change. A retry sends exactly this again, with the same ID. The transport
 * is not sent: it names the lane of `body.laneId` for the operator.
 */
export type AllowanceCommand = {
  commandId: string;
  transport: 'scripted' | 'live';
  /** Always bound to the lane that was read; only the HTTP contract still accepts none. */
  body: SetAllowance & { laneId: string };
};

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

const NOT_SAVED: Partial<Record<string, string>> = {
  '409 allowance_revision_mismatch':
    'the account policy changed after you read it. Check the refreshed figures and submit again.',
  '409 allowance_command_conflict':
    'this change ID already belongs to a different change. Check the refreshed figures and submit again.',
  '409 allowance_unavailable':
    'the allowance cannot be changed as submitted (the administered lane changed, there is no single account or lane, or the policy is unsupported). Check the refreshed figures and submit again.',
  '400 invalid_request': 'the server rejected the request as invalid.',
};

/**
 * Why the server certainly saved nothing, or undefined. The caller names the lane. Every other failure (lost response,
 * timeout, 503, refused access, unreadable success) may follow a saved change.
 */
export function notSavedReason(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) {
    return undefined;
  }
  return NOT_SAVED[`${error.status} ${error.code}`];
}

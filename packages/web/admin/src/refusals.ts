import type { AdminRefusalCode } from '@offscreen/admin/schemas';
import { ApiError } from '@offscreen/web-http';

/** The reader has no access, or the account is not there. The server does not say which. */
export const isNotAvailable = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

type Refusal = Readonly<{ status: number; why: string }>;

/* Codes that do not say whether the change was saved, or that end the session elsewhere. */
type Inconclusive =
  'unauthenticated' | 'forbidden' | 'web_owner_changed' | 'outcome_unknown';
type Definite<OtherChange extends string> = Record<
  Exclude<AdminRefusalCode, Inconclusive | OtherChange>,
  Refusal
>;
/** As it is looked up: with whatever code a failure carries. */
type Refusals = Partial<Record<string, Refusal>>;

const NOT_SAVED: Refusals = {
  allowance_revision_mismatch: {
    status: 409,
    why: 'the limit changed after you read it. Check the refreshed figures and submit again.',
  },
  allowance_command_conflict: {
    status: 409,
    why: 'this change ID already belongs to a different change. Check the refreshed figures and submit again.',
  },
  allowance_unavailable: {
    status: 409,
    why: "the limit cannot be changed as submitted (the Usage account is not this user's). Check the refreshed figures and submit again.",
  },
  invalid_request: {
    status: 400,
    why: 'the server rejected the request as invalid.',
  },
  not_available: {
    status: 404,
    why: 'this account cannot be changed under your current grants. Check the refreshed figures.',
  },
  unavailable: {
    status: 503,
    why: 'the limit could not be changed right now. Check the refreshed figures and submit again.',
  },
} satisfies Definite<`freeze_${string}`>;

const FREEZE_NOT_SAVED: Refusals = {
  freeze_revision_mismatch: {
    status: 409,
    why: 'the freeze changed after you read it. Check the refreshed state and submit again.',
  },
  freeze_command_conflict: {
    status: 409,
    why: 'this change ID already belongs to a different change. Check the refreshed state and submit again.',
  },
  invalid_request: {
    status: 400,
    why: 'the server rejected the request as invalid.',
  },
  not_available: {
    status: 404,
    why: 'this cannot be changed under your current grants. Check the refreshed state.',
  },
  unavailable: {
    status: 503,
    why: 'it could not be changed right now. Check the refreshed state and submit again.',
  },
} satisfies Definite<`allowance_${string}`>;

/*
 * Why the server certainly saved nothing, or undefined. The caller names what was changed. Every
 * other failure (lost response, timeout, `outcome_unknown`, an unreadable success) may follow a
 * saved change.
 */
function reasonIn(refusals: Refusals, error: unknown): string | undefined {
  if (!(error instanceof ApiError)) {
    return undefined;
  }
  const refusal = refusals[error.code];
  return refusal?.status === error.status ? refusal.why : undefined;
}

export const notSavedReason = (error: unknown) => reasonIn(NOT_SAVED, error);
export const freezeNotSavedReason = (error: unknown) =>
  reasonIn(FREEZE_NOT_SAVED, error);

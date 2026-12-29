import type { AdminRefusalCode } from '@offscreen/admin/schemas';
import { ApiError } from '@offscreen/web-http';

/** The reader has no access, or the account is not there. The server does not say which. */
export const isNotAvailable = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

type Refusal = Readonly<{ status: number; why: string }>;

/* Codes that do not say whether the change was saved, or that end the session elsewhere. */
type Inconclusive = 'unauthenticated' | 'web_owner_changed' | 'outcome_unknown';
type Definite<OtherChange extends string> = Record<
  Exclude<AdminRefusalCode, Inconclusive | OtherChange>,
  Refusal
>;
/** As it is looked up: with whatever code a failure carries. */
type Refusals = Partial<Record<string, Refusal>>;

const MAY_NOT_ENTER: Refusal = {
  status: 403,
  why: 'you may no longer enter Control.',
};

const NOT_SAVED: Refusals = {
  forbidden: MAY_NOT_ENTER,
  allowance_revision_mismatch: {
    status: 409,
    why: 'the limit changed after you read it. Check the figures before you submit again.',
  },
  allowance_command_conflict: {
    status: 409,
    why: 'this change ID already belongs to a different change. Check the figures before you submit again.',
  },
  allowance_unavailable: {
    status: 409,
    why: "the limit cannot be changed as submitted (the Usage account is not this user's). Check the figures before you submit again.",
  },
  invalid_request: {
    status: 400,
    why: 'the server rejected the request as invalid.',
  },
  not_available: {
    status: 404,
    why: 'this account cannot be changed under your current grants.',
  },
  unavailable: {
    status: 503,
    why: 'the limit could not be changed right now. Check the figures before you submit again.',
  },
} satisfies Definite<`freeze_${string}`>;

const FREEZE_NOT_SAVED: Refusals = {
  forbidden: MAY_NOT_ENTER,
  freeze_revision_mismatch: {
    status: 409,
    why: 'the freeze changed after you read it. Check the state before you submit again.',
  },
  freeze_command_conflict: {
    status: 409,
    why: 'this change ID already belongs to a different change. Check the state before you submit again.',
  },
  invalid_request: {
    status: 400,
    why: 'the server rejected the request as invalid.',
  },
  not_available: {
    status: 404,
    why: 'this cannot be changed under your current grants.',
  },
  unavailable: {
    status: 503,
    why: 'it could not be changed right now. Check the state before you submit again.',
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

const OF_ONE_SENDING = new Set(['unavailable', 'not_available', 'forbidden']);

/** A refusal of a second sending that says nothing about the first, which may have saved (ADW-56). */
export const speaksOfOneSending = (error: unknown): boolean =>
  error instanceof ApiError && OF_ONE_SENDING.has(error.code);

export const notSavedReason = (error: unknown) => reasonIn(NOT_SAVED, error);
export const freezeNotSavedReason = (error: unknown) =>
  reasonIn(FREEZE_NOT_SAVED, error);

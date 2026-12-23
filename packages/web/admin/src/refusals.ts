import { ApiError } from '@offscreen/web-http';

/** The reader has no access, or the account is not there. The server does not say which. */
export const isNotAvailable = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

/* Admin's definite refusals: each means nothing was written. */
type Refusals = Partial<Record<string, string>>;

const NOT_SAVED: Refusals = {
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

const FREEZE_NOT_SAVED: Refusals = {
  '409 freeze_revision_mismatch':
    'the freeze changed after you read it. Check the refreshed state and submit again.',
  '409 freeze_command_conflict':
    'this change ID already belongs to a different change. Check the refreshed state and submit again.',
  '400 invalid_request': 'the server rejected the request as invalid.',
  '404 not_available':
    'this cannot be changed under your current grants. Check the refreshed state.',
  '503 unavailable':
    'it could not be changed right now. Check the refreshed state and submit again.',
};

/*
 * Why the server certainly saved nothing, or undefined. The caller names what was changed. Every
 * other failure (lost response, timeout, `outcome_unknown`, an unreadable success) may follow a
 * saved change.
 */
const reasonIn =
  (refusals: Refusals) =>
  (error: unknown): string | undefined =>
    error instanceof ApiError
      ? refusals[`${String(error.status)} ${error.code}`]
      : undefined;

export const notSavedReason = reasonIn(NOT_SAVED);
export const freezeNotSavedReason = reasonIn(FREEZE_NOT_SAVED);

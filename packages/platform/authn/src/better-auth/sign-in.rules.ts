import { validateHeaderValue } from 'node:http';

import { APIError } from 'better-auth/api';

/** OAuth inputs the SDK would take from a caller, and the one GitHub flow never needs. */
const REFUSED_FIELDS = [
  'scopes',
  'additionalParams',
  'loginHint',
  'idToken',
  'additionalData',
];
const REDIRECT_FIELDS = [
  'callbackURL',
  'newUserCallbackURL',
  'errorCallbackURL',
];

/** Throws the refusal of a start request, before any state is stored. It never repeats the input. */
export function refuseSignInInput(body: unknown): void {
  if (typeof body !== 'object' || body === null) {
    return;
  }
  if (REFUSED_FIELDS.some((field) => Object.hasOwn(body, field))) {
    throw new APIError('BAD_REQUEST', {
      code: 'SIGN_IN_PARAMETER_REFUSED',
      message: 'Sign-in parameter refused',
    });
  }
  const redirects = REDIRECT_FIELDS.map((field): unknown =>
    Reflect.get(body, field),
  );
  if (redirects.some((url) => typeof url === 'string' && !fitsHeader(url))) {
    throw new APIError('BAD_REQUEST', {
      code: 'INVALID_REDIRECT_URL',
      message: 'Redirect URL refused',
    });
  }
}

/** Whether Node would send this value: a refusal at the redirect itself would answer a plain 500. */
function fitsHeader(value: string): boolean {
  try {
    validateHeaderValue('location', value);
    return true;
  } catch {
    return false;
  }
}

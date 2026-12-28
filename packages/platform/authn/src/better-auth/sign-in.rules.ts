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
const INVALID_REDIRECT_URL = {
  code: 'INVALID_REDIRECT_URL',
  message: 'Redirect URL refused',
};
const REDIRECT_FIELDS = [
  'callbackURL',
  'newUserCallbackURL',
  'errorCallbackURL',
];

/** Throws the refusal of a start request, before any state is stored. It never repeats the input. */
export function refuseSignInInput(body: unknown, origin: string): void {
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
  ).filter((url) => typeof url === 'string');
  if (redirects.some((url) => !fitsHeader(url))) {
    throw new APIError('BAD_REQUEST', INVALID_REDIRECT_URL);
  }
  if (redirects.some((url) => !staysOn(url, origin))) {
    throw new APIError('FORBIDDEN', INVALID_REDIRECT_URL);
  }
}

/** Whether a `state` could be that of a started sign-in, which the SDK draws from these characters. */
export function isPossibleState(state: string): boolean {
  return /^[\w-]*$/.test(state);
}

/**
 * Whether the address, resolved as a browser resolves it, is on `origin` and keeps a path that
 * cannot be read as the name of a host when it is written without the origin.
 */
function staysOn(url: string, origin: string): boolean {
  if (!URL.canParse(url, origin)) {
    return false;
  }
  const resolved = new URL(url, origin);
  return resolved.origin === origin && !resolved.pathname.startsWith('//');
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

import { validateHeaderValue } from 'node:http';
import { APIError } from 'better-auth/api';

/** Caller-chosen OAuth inputs the fixed GitHub flow never needs. */
const REFUSED_SIGN_IN_FIELDS = [
  'scopes',
  'additionalParams',
  'loginHint',
  'idToken',
  'additionalData',
] as const;
const REDIRECT_FIELDS = [
  'callbackURL',
  'newUserCallbackURL',
  'errorCallbackURL',
] as const;

/** Refused before any OAuth state exists or the provider is contacted; never echoes the input. */
export function refuseSignInInput(body: unknown): void {
  if (typeof body !== 'object' || body === null) {
    return;
  }
  if (REFUSED_SIGN_IN_FIELDS.some((field) => Object.hasOwn(body, field))) {
    throw new APIError('BAD_REQUEST', {
      code: 'SIGN_IN_PARAMETER_REFUSED',
      message: 'Sign-in parameter refused',
    });
  }
  for (const field of REDIRECT_FIELDS) {
    const value: unknown = Reflect.get(body, field);
    if (typeof value !== 'string') {
      continue;
    }
    try {
      // The URL later becomes a Location header; a value Node would refuse there is refused now.
      validateHeaderValue('location', value);
    } catch {
      throw new APIError('BAD_REQUEST', {
        code: 'INVALID_REDIRECT_URL',
        message: 'Redirect URL refused',
      });
    }
  }
}

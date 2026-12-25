import { expect, test } from 'vitest';

import { refuseSignInInput } from './sign-in.rules.js';

test.each([
  { field: 'scopes' },
  { field: 'additionalParams' },
  { field: 'loginHint' },
  { field: 'idToken' },
  { field: 'additionalData' },
])(
  'AN-8 AN-80 a start request with $field is refused, without its value',
  ({ field }) => {
    const body = { provider: 'github', [field]: 'canary' };

    expect(() => {
      refuseSignInInput(body);
    }).toThrow(
      expect.objectContaining({
        statusCode: 400,
        body: {
          code: 'SIGN_IN_PARAMETER_REFUSED',
          message: 'Sign-in parameter refused',
        },
      }),
    );
  },
);

test.each([{ value: undefined }, { value: null }, { value: '' }])(
  'AN-8 a start request that names a refused field with $value is refused',
  ({ value }) => {
    expect(() => {
      refuseSignInInput({ provider: 'github', scopes: value });
    }).toThrow(expect.objectContaining({ statusCode: 400 }));
  },
);

test.each([
  { field: 'callbackURL', holds: 'a line break', url: '/canary\r\nX: 1' },
  { field: 'callbackURL', holds: 'a line feed', url: '/canary\n' },
  { field: 'callbackURL', holds: 'a zero byte', url: '/canary\0' },
  { field: 'callbackURL', holds: 'a wide character', url: '/canary☃' },
  { field: 'newUserCallbackURL', holds: 'a line feed', url: '/canary\n' },
  { field: 'errorCallbackURL', holds: 'a line feed', url: '/canary\n' },
])(
  'AN-66 AN-80 a $field with $holds is refused, without its value',
  ({ field, url }) => {
    expect(() => {
      refuseSignInInput({ [field]: url });
    }).toThrow(
      expect.objectContaining({
        statusCode: 400,
        body: {
          code: 'INVALID_REDIRECT_URL',
          message: 'Redirect URL refused',
        },
      }),
    );
  },
);

test.each([
  { given: 'no body', body: undefined },
  { given: 'an empty body', body: null },
  { given: 'a text', body: 'scopes' },
  { given: 'a plain request', body: { provider: 'github' } },
  {
    given: 'a redirect URL that a header can carry',
    body: { provider: 'github', callbackURL: '/library?x=%E2%98%83' },
  },
  { given: 'a redirect URL that is no text', body: { callbackURL: 1 } },
])('AN-8 AN-66 $given is left to the SDK', ({ body }) => {
  refuseSignInInput(body);

  expect.assertions(0);
});

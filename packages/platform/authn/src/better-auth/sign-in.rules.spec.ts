import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APIError } from 'better-auth/api';
import { refuseSignInInput } from './sign-in.rules.js';

function refusedWith(body: unknown, code: string) {
  assert.throws(
    () => {
      refuseSignInInput(body);
    },
    (error: unknown) => {
      assert.ok(error instanceof APIError);
      assert.equal(error.statusCode, 400);
      assert.equal(error.body?.code, code);
      assert.ok(!JSON.stringify(error.body).includes('canary'));
      return true;
    },
  );
}

test('AN-8 every caller-chosen OAuth input is refused, whatever it holds', () => {
  for (const field of [
    'scopes',
    'additionalParams',
    'loginHint',
    'idToken',
    'additionalData',
  ]) {
    for (const value of ['canary', undefined, null, '']) {
      refusedWith(
        { provider: 'github', [field]: value },
        'SIGN_IN_PARAMETER_REFUSED',
      );
    }
  }
});

test('AN-9 a redirect URL that no header can carry is refused, in each of the three fields', () => {
  for (const field of [
    'callbackURL',
    'newUserCallbackURL',
    'errorCallbackURL',
  ]) {
    for (const value of [
      '/canary\r\nSet-Cookie: x=1',
      '/canary\n',
      '/canary\0',
      '/canary☃',
    ]) {
      refusedWith({ [field]: value }, 'INVALID_REDIRECT_URL');
    }
  }
});

test('AN-8 AN-9 a plain start request and a body that is not an object are left to the SDK', () => {
  for (const body of [
    undefined,
    null,
    'scopes',
    { provider: 'github' },
    {
      provider: 'github',
      callbackURL: '/library?x=%E2%98%83',
      newUserCallbackURL: 1,
      errorCallbackURL: undefined,
    },
  ]) {
    assert.doesNotThrow(() => {
      refuseSignInInput(body);
    });
  }
});

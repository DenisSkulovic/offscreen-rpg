import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '@offscreen/api/app';
import { betterAuth } from 'better-auth';
import {
  authOptions,
  createAuthnServices,
  deriveOwnerTagKey,
} from '@offscreen/authn';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';

test('email sign-in is not a runtime path', async () => {
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: 'postgresql://localhost/auth_email_disabled_unused',
    }),
    () => {
      void 0;
    },
  );
  const origin = 'http://localhost:3000';
  const secret = 'integration-only-not-a-runtime-secret-1234';
  const config = {
    origin,
    secret,
    githubClientId: 'client',
    githubClientSecret: 'secret',
  };
  const instance = betterAuth({
    ...authOptions(database.db, config),
    rateLimit: { enabled: false },
  });
  const auth = Object.assign(instance, {
    ownerTagKey: deriveOwnerTagKey(secret),
  });
  // The session reads of a product instance over the same store and secret.
  const { sessions } = createAuthnServices(database.db, config);
  const app = await createApp(database, { auth, sessions }, origin);
  try {
    await app.listen(0, '127.0.0.1');
    const bound = await app.getUrl();
    const rejected = await fetch(`${bound}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({
        email: 'nobody@example.com',
        password: 'wrong-password-value',
      }),
    });
    // Not an admitted operation: refused before the SDK, whatever the Origin.
    assert.equal(rejected.status, 404);
    const csrf = await fetch(`${bound}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
      },
      body: JSON.stringify({
        email: 'nobody@example.com',
        password: 'wrong-password-value',
      }),
    });
    assert.equal(csrf.status, 404);
    const anonymous = await fetch(`${bound}/api/me`);
    assert.equal(anonymous.status, 401);
  } finally {
    await app.close();
  }
});

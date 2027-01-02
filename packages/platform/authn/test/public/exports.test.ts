import { readFileSync } from 'node:fs';
import * as root from '@offscreen/authn';
import * as db from '@offscreen/authn/db';
import * as schemas from '@offscreen/authn/schemas';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

test('AN-58 the root exports exactly the declared runtime names', () => {
  expect(Object.keys(root).sort()).toStrictEqual([
    'APIError',
    'AccountClosureService',
    'OWNER_TAG_HEADER',
    'SessionService',
    'authOptions',
    'checkOwnerTag',
    'createAccountClosures',
    'createAccountErasure',
    'createAuthnServices',
    'createUserDirectory',
    'deriveOwnerTag',
    'deriveOwnerTagKey',
    'parseCookies',
    'readAuthConfig',
    'toNodeHandler',
  ]);
});

test('AN-59 the schemas entry exports exactly the projection and the tag format', () => {
  expect(Object.keys(schemas).sort()).toStrictEqual([
    'OWNER_TAG_PATTERN',
    'accountClosureSchema',
    'currentUserSchema',
  ]);
});

test('AN-60 the db entry exports exactly the tables and their relations', () => {
  expect(Object.keys(db).sort()).toStrictEqual([
    'account',
    'accountClosure',
    'accountRelations',
    'session',
    'sessionRelations',
    'user',
    'userRelations',
    'verification',
  ]);
});

test('AN-78 the services are exactly the instance, the sessions, the users and the closures', () => {
  const services = root.createAuthnServices(
    scriptedDatabase().db,
    {
      origin: 'http://localhost:3000',
      secret: 'exports-test-placeholder-secret-1234567',
      githubClientId: 'client-id',
      githubClientSecret: 'client-secret',
    },
    { warn: () => undefined, error: () => undefined },
  );

  expect(Object.keys(services).sort()).toStrictEqual([
    'auth',
    'closures',
    'sessions',
    'users',
  ]);
});

test('AN-111 the removal command is the one bin, and no entry offers the removal', () => {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  );

  expect(manifest).toMatchObject({
    scripts: { 'clear-expired': 'node dist/src/clear-expired.entry.js' },
  });
  expect(manifest).toHaveProperty('bin', {
    'storyhand-authn-clear-expired': './dist/src/clear-expired.entry.js',
  });
  expect(Object.keys(root)).not.toContain('ExpiryService');
});

import assert from 'node:assert/strict';
import { test } from 'vitest';
import { HttpException, type CanActivate } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { deriveOwnerTag, deriveOwnerTagKey } from '@offscreen/authn';
import { stub } from '../../../test/fixtures/stub.js';
import { OwnerQueryTagGuard, OwnerTagGuard } from './owner-tag.guard.js';
import type { AuthenticatedRequest } from './session-check.service.js';

const KEY = deriveOwnerTagKey('owner-tag-placeholder-secret-1234567890ab');
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
const tag = (sessionId: string) =>
  deriveOwnerTag(KEY, { userId: USER.id, sessionId });
const good = tag('session-1');

function admits(
  guard: CanActivate,
  parts: Pick<AuthenticatedRequest, 'rawHeaders'> | { originalUrl: string },
  session = 'session-1',
) {
  const request = stub<AuthenticatedRequest>({
    ...parts,
    user: { ...USER, ownerTag: tag(session), accountTag: 'a' },
  });
  return guard.canActivate(new ExecutionContextHost([request]));
}

/** The refusal is thrown, so the handler behind the guard never runs. */
function refused(admit: () => unknown, status: number, code: string) {
  assert.throws(admit, (error) => {
    assert.ok(error instanceof HttpException);
    assert.equal(error.getStatus(), status);
    assert.deepEqual(error.getResponse(), { code });
    return true;
  });
}

const withHeader = (...values: string[]) => ({
  rawHeaders: [
    'Cookie',
    's=1',
    ...values.flatMap((value) => ['X-Offscreen-Owner', value]),
  ],
});
const byHeader = (values: string[], session?: string) => () =>
  admits(new OwnerTagGuard(), withHeader(...values), session);

test('API-23 guard outcomes: missing 428, malformed and duplicate 400, unequal 409, equal 200', () => {
  refused(byHeader([]), 428, 'web_owner_required');
  refused(byHeader(['nope']), 400, 'web_owner_malformed');
  refused(byHeader([`${good}, ${good}`]), 400, 'web_owner_malformed');
  refused(byHeader([tag('other')]), 409, 'web_owner_changed');
  // Two separate header lines are a duplicate even when equal.
  refused(byHeader([good, good]), 400, 'web_owner_malformed');
  assert.equal(byHeader([good])(), true);
  // Re-login: the old tag is refused.
  refused(byHeader([good], 'session-2'), 409, 'web_owner_changed');
  assert.equal(byHeader([tag('session-2')], 'session-2')(), true);
});

test('API-24 an event stream carries the tag in the owner query field, with the same refusals', () => {
  const byQuery = (query: string) => () =>
    admits(new OwnerQueryTagGuard(), {
      originalUrl: `/api/stories/1/events${query}`,
    });
  refused(byQuery(''), 428, 'web_owner_required');
  refused(byQuery('?owner=nope'), 400, 'web_owner_malformed');
  refused(byQuery(`?owner=${good}&owner=${good}`), 400, 'web_owner_malformed');
  refused(byQuery(`?owner=${tag('other')}`), 409, 'web_owner_changed');
  assert.equal(byQuery(`?owner=${good}`)(), true);
});

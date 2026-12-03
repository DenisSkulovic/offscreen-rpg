import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NestLogger } from '../dist/src/bootstrap/nest-logger.js';

function capture() {
  const records = [];
  const sink = (level) => (fields, msg) => records.push({ level, fields, msg });
  return { records, logger: { warn: sink('warn'), error: sink('error') } };
}

test('error and warn log only an identifier-like context, never messages or stacks', () => {
  const { records, logger } = capture();
  const nest = new NestLogger(logger);
  nest.error(
    'user@example.com failed',
    'Error: boom\n    at /srv/app/secret.js:1:1',
    'ExceptionsHandler',
  );
  nest.error('msg', 'Error: stack at /srv/app\n at x');
  nest.error('msg');
  nest.warn('token=abc', 'SomeService');
  nest.warn('token=abc', 'has spaces and /slashes');
  assert.deepEqual(
    records.map((r) => r.fields.context),
    ['ExceptionsHandler', undefined, undefined, 'SomeService', undefined],
  );
  assert.ok(
    !JSON.stringify(records).includes('example.com') &&
      !JSON.stringify(records).includes('abc'),
  );
});

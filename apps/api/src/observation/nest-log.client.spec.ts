import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Logger } from '@offscreen/observability';
import { stub } from '../../test/fixtures/stub.js';
import { NestLogger } from './nest-log.client.js';

function capture() {
  const records: { level: string; fields: unknown; msg: unknown }[] = [];
  const sink = (level: string) => (fields: unknown, msg?: unknown) => {
    records.push({ level, fields, msg });
  };
  const logger = stub<Logger>({ warn: sink('warn'), error: sink('error') });
  return { records, logger };
}

test('API-62 error and warn log only a fixed record, never messages, contexts or stacks', () => {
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
  nest.error('msg', 'stack', 'CanaryIdentifier');
  nest.warn('msg', 'CanaryIdentifier');
  assert.deepEqual(
    records,
    ['error', 'error', 'error', 'warn', 'warn', 'error', 'warn'].map(
      (level) => ({
        level,
        fields: {},
        msg: level === 'warn' ? 'nest warning' : 'nest error',
      }),
    ),
  );
});

test('API-62 the framework levels below warn write nothing at all', () => {
  // The stub refuses any logger member but `warn` and `error`.
  const { records, logger } = capture();
  const nest = new NestLogger(logger);
  nest.log();
  nest.debug();
  nest.verbose();
  assert.deepEqual(records, []);
});

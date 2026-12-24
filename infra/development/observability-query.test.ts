import assert from 'node:assert/strict';
import { test } from 'vitest';
import { queryUrl } from './observability-query.ts';

const TRACE = 'a'.repeat(32);

test.each([
  [
    'logs',
    '{service_name="game-worker"}',
    'http://loki:3100/loki/api/v1/query_range?query=%7Bservice_name%3D%22game-worker%22%7D&',
  ],
  [
    'traces',
    '{ name = "x" }',
    'http://tempo:3200/api/search?q=%7B+name+%3D+%22x%22+%7D&',
  ],
  ['trace', TRACE, `http://tempo:3200/api/traces/${TRACE}`],
  ['metrics', 'up', 'http://localhost:9090/api/v1/query?query=up'],
])(
  'OBG-38 a query of %s goes to its own backend',
  (kind, expression, start) => {
    assert.ok(queryUrl(kind, expression)?.startsWith(start));
  },
);

test.each([
  ['logs', ''],
  ['users', 'x'],
  ['toString', 'x'],
  ['trace', 'not-an-id'],
])('OBG-38 any other query has no address: %s "%s"', (kind, expression) => {
  assert.equal(queryUrl(kind, expression), undefined);
});

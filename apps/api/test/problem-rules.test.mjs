import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyProblem } from '../dist/src/http/problems/problem.rules.js';

test('API-42 API-43 a thrown value is classified by its code and status only', () => {
  const cases = [
    ['boom', 500, 'internal_error'],
    [{ status: 'commitUnknown', code: 'forbidden' }, 503, 'outcome_unknown'],
    [{ code: 'forbidden' }, 403, 'forbidden'],
    [{ expose: true, type: 'x', status: 413 }, 413, 'body_too_large'],
    [{ expose: true, type: 'x', status: 418 }, 418, 'invalid_request'],
    [{ expose: true, type: 'x', status: 502 }, 500, 'internal_error'],
  ];
  for (const [thrown, status, code] of cases) {
    assert.deepEqual(classifyProblem(thrown), { status, code });
  }
});

import assert from 'node:assert/strict';
import { test } from 'vitest';
import { HttpException, NotFoundException } from '@nestjs/common';
import { AuthorityDenied } from '@offscreen/stories';
import { CodecBusyError } from '@offscreen/text-versioning';
import { classifyProblem } from './problem.rules.js';

function classifies(cases: [unknown, number, string][]) {
  for (const [thrown, status, code] of cases) {
    assert.deepEqual(classifyProblem(thrown), { status, code });
  }
}

test('API-42 API-43 a thrown value is classified by its code and status only', () => {
  classifies([
    ['boom', 500, 'internal_error'],
    [{ code: 'forbidden' }, 403, 'forbidden'],
    [{ expose: true, type: 'x', status: 413 }, 413, 'body_too_large'],
    [{ expose: true, type: 'x', status: 418 }, 418, 'invalid_request'],
    [{ expose: true, type: 'x', status: 502 }, 500, 'internal_error'],
  ]);
});

test('API-104 a commit whose outcome is unknown is outcome_unknown, whatever else it carries', () => {
  classifies([
    [{ status: 'commitUnknown', code: 'forbidden' }, 503, 'outcome_unknown'],
  ]);
});

test('API-43 a value the API does not classify answers 500 internal_error', () => {
  classifies([
    [undefined, 500, 'internal_error'],
    [null, 500, 'internal_error'],
    [new Error('x'), 500, 'internal_error'],
    [{ code: 'toString', message: 'x' }, 500, 'internal_error'],
    [{ code: '23505', status: 409 }, 500, 'internal_error'],
    // Not body-parser's own error: nothing says it may be shown.
    [{ expose: false, type: 'x', status: 413 }, 500, 'internal_error'],
    [{ expose: true, status: 413 }, 500, 'internal_error'],
    [{ expose: true, type: 'x', status: 302 }, 500, 'internal_error'],
    [{ expose: true, type: 'x', status: '413' }, 500, 'internal_error'],
  ]);
});

test('API-41 a framework refusal takes its table code, or else the code of its status', () => {
  classifies([
    [
      new HttpException({ code: 'maximum_changed' }, 400),
      409,
      'maximum_changed',
    ],
    [new HttpException({ code: 'secret-canary' }, 409), 409, 'invalid_request'],
    [new NotFoundException('story secret-canary'), 404, 'not_available'],
    [new HttpException('text', 418), 418, 'invalid_request'],
    [new HttpException('text', 502), 502, 'internal_error'],
  ]);
});

test('API-21 denied authority is classified as a missing resource', () => {
  classifies([[new AuthorityDenied(), 404, 'not_available']]);
});

test('API-45 a busy codec is content_busy', () => {
  classifies([[new CodecBusyError(), 503, 'content_busy']]);
});

test.todo('API-102 no free database connection in time is unavailable');

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { VALIDATE, VALIDATE_SEMANTIC, uuidParam } from './validation.pipe.js';

const body = {
  type: 'body',
  schema: z.strictObject({ n: z.number() }),
} as const;

test('API-14 a value inside its schema passes to the handler', async () => {
  for (const pipe of [VALIDATE, VALIDATE_SEMANTIC]) {
    assert.deepEqual(await pipe.transform({ n: 1 }, body), { n: 1 });
  }
});

test('API-14 a value outside its schema answers 400, or 422 on a semantic route', async () => {
  await assert.rejects(
    async () => VALIDATE.transform({ n: 'x' }, body),
    BadRequestException,
  );
  await assert.rejects(
    async () => VALIDATE_SEMANTIC.transform({ n: 'x' }, body),
    UnprocessableEntityException,
  );
});

test('API-14 an identifier is a canonical lowercase UUID', () => {
  const id = '3f2b8c1e-9a4d-4c6f-8e2a-1b7d5f9c0a3e';
  assert.equal(uuidParam.parse(id), id);
  for (const refused of [id.toUpperCase(), id.replaceAll('-', ''), 'abc', '']) {
    assert.equal(uuidParam.safeParse(refused).success, false, refused);
  }
});

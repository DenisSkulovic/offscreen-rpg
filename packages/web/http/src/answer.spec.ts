import { describe, expect, it } from 'vitest';
import { json, problemSchema, schema } from '../test/fixtures/answers';
import { readAnswer } from './answer';
import { ApiError } from './api-error';

const expected = { status: 200, schema, problemSchema };

/** The error an answer is reported as. */
async function refusalOf(
  response: Response,
  expectation: Parameters<typeof readAnswer>[2] = expected,
): Promise<unknown> {
  const text = await response.text();
  try {
    readAnswer(response.status, text, expectation);
  } catch (error) {
    return error;
  }
  throw new Error('the answer was accepted');
}

describe('the expected status', () => {
  it('WH-10 gives the output of the caller schema', () => {
    expect(readAnswer(200, '{"ok":true,"extra":1}', expected)).toEqual({
      ok: true,
    });
    expect(
      readAnswer(202, '{"ok":true}', { ...expected, status: 202 }),
    ).toEqual({ ok: true });
  });

  it('WH-11 a body that is not JSON or that the schema rejects is malformed_response', async () => {
    for (const response of [
      new Response('not-json', { status: 200 }),
      json(200, { ok: false }),
      new Response(null, { status: 200 }),
    ]) {
      await expect(refusalOf(response)).resolves.toMatchObject({
        status: 200,
        code: 'malformed_response',
      });
    }
  });

  it('WH-12 another 2xx is unexpected_status, never success', async () => {
    await expect(
      refusalOf(json(200, { ok: true }), { ...expected, status: 202 }),
    ).resolves.toMatchObject({ status: 200, code: 'unexpected_status' });
  });
});

describe('a refusal', () => {
  it('WH-13 reports a valid refusal with its status, code and validated fields', async () => {
    await expect(
      refusalOf(
        json(403, {
          type: 'about:blank',
          status: 403,
          code: 'hold_not_permitted',
        }),
      ),
    ).resolves.toMatchObject({ status: 403, code: 'hold_not_permitted' });
    await expect(
      refusalOf(
        json(404, {
          type: 'about:blank',
          status: 404,
          code: 'launch_unknown',
          certainAfter: '2030-01-01T00:00:00.000Z',
        }),
      ),
    ).resolves.toMatchObject({
      status: 404,
      code: 'launch_unknown',
      problem: { certainAfter: '2030-01-01T00:00:00.000Z' },
    });
  });

  it('WH-13 an incomplete or mismatched problem document is invalid_problem', async () => {
    for (const [status, response] of [
      [403, json(403, { code: 'forbidden' })],
      [403, json(403, { type: 'about:blank', status: 400, code: 'forbidden' })],
      [401, new Response('', { status: 401 })],
      [500, new Response('<html>', { status: 500 })],
    ] as const) {
      await expect(refusalOf(response)).resolves.toMatchObject({
        status,
        code: 'invalid_problem',
      });
    }
    const absence = await refusalOf(
      json(404, {
        type: 'about:blank',
        status: 404,
        code: 'launch_not_admitted',
      }),
    );
    expect(absence).toBeInstanceOf(ApiError);
    expect(absence).toMatchObject({ status: 404, code: 'launch_not_admitted' });
    expect(absence).not.toHaveProperty('problem.certainAfter');
  });

  it('WH-13 passes other validated problem fields through without interpreting codes', async () => {
    const wide = {
      safeParse(value: unknown) {
        if (
          value !== null &&
          typeof value === 'object' &&
          'status' in value &&
          typeof value.status === 'number' &&
          'code' in value &&
          typeof value.code === 'string' &&
          'retryAt' in value &&
          typeof value.retryAt === 'string'
        ) {
          return {
            success: true as const,
            data: {
              status: value.status,
              code: value.code,
              retryAt: value.retryAt,
            },
          };
        }
        return { success: false as const };
      },
    };
    await expect(
      refusalOf(
        json(409, {
          type: 'about:blank',
          status: 409,
          code: 'busy',
          retryAt: 'soon',
        }),
        { ...expected, problemSchema: wide },
      ),
    ).resolves.toMatchObject({
      status: 409,
      code: 'busy',
      problem: { retryAt: 'soon' },
    });
  });
});

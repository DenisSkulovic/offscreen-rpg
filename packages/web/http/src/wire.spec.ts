import { describe, expect, it } from 'vitest';
import { problemSchema } from './wire';

describe('the shared problem schema', () => {
  it('WH-26 the shared schema accepts the error body the API sends, whatever else it carries', () => {
    // As `apps/api/src/http/problems/problem.client.ts` renders it (API-41, API-42).
    const body = {
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: 'web_owner_changed',
      requestId: '99a494e0-69d8-4186-b1a4-a0fc013b8236',
    };
    const read = { status: 409, code: 'web_owner_changed' };
    for (const sent of [body, { ...body, later: [1] }]) {
      expect(problemSchema.safeParse(sent)).toEqual({
        success: true,
        data: read,
      });
    }
    for (const invalid of [
      { ...body, status: 200 },
      { ...body, code: '' },
      { status: 409 },
    ]) {
      expect(problemSchema.safeParse(invalid).success).toBe(false);
    }
  });
});

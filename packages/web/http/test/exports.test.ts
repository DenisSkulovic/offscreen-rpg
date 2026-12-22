import { describe, expect, it, vi } from 'vitest';
import * as browser from '@offscreen/web-http';
import * as server from '@offscreen/web-http/server';

vi.mock('server-only', () => ({}));

describe('public surface', () => {
  it('WH-24 the root exports exactly ApiError, isOwnerRefusal, problemSchema and requestJson', () => {
    expect(Object.keys(browser).sort()).toEqual([
      'ApiError',
      'isOwnerRefusal',
      'problemSchema',
      'requestJson',
    ]);
  });

  it('WH-26 the shared schema accepts the error body the API sends, whatever else it carries', async () => {
    const { problemSchema } = await vi.importActual<{
      problemSchema: browser.JsonParser<unknown>;
    }>('../src/index');
    // As `apps/api/src/http/problem-details.filter.ts` renders it (API-41, API-42).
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

  it('WH-25 the server entry exports exactly ApiError and requestJson', () => {
    expect(Object.keys(server).sort()).toEqual(['ApiError', 'requestJson']);
  });
});

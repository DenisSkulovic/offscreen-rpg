import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { NestProtocolError } from './nest-errors';
import { parseNestJson } from './parse-nest-json';

const sampleSchema = z.object({ id: z.string(), title: z.string() });

describe('parseNestJson', () => {
  it('returns validated DTO on well-formed Nest JSON', async () => {
    const response = new Response(JSON.stringify({ id: 'a', title: 'Scene' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    await expect(parseNestJson(response, sampleSchema)).resolves.toEqual({
      id: 'a',
      title: 'Scene',
    });
  });

  it('schema failure names only issue paths, never payload values (negative)', async () => {
    const response = new Response(JSON.stringify({ id: 1, title: 'SECRET-VALUE' }));
    const error = await parseNestJson(response, sampleSchema).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NestProtocolError);
    expect((error as Error).message).toContain('id');
    expect((error as Error).message).not.toContain('SECRET-VALUE');
  });

  it('non-JSON body fails closed without quoting or chaining payload text (negative)', async () => {
    const response = new Response('SECRET-TEXT not-json', { status: 200 });
    const error = await parseNestJson(response, sampleSchema).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NestProtocolError);
    expect((error as Error).message).not.toContain('SECRET-TEXT');
    expect((error as Error).cause).toBeUndefined();
  });
});

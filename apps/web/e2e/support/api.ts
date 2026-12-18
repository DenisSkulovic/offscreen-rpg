// What the specs read from the running API's `/api/me`: the signed-in user's id and owner tag.
import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

const me = z.object({ id: z.string(), ownerTag: z.string() });

export async function readMe(
  request: APIRequestContext,
): Promise<{ id: string; ownerTag: string }> {
  return me.parse(await (await request.get('/api/me')).json());
}

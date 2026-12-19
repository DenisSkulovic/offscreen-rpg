import { once } from 'node:events';
import type { MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import type { Refusal } from '@offscreen/story-play/renewal';
import { z } from 'zod';
import { RefusalError } from '../../http/refusal-codes.js';

export const numberParam = z.coerce.number().int().min(1);
export const cursorQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  before: z.string().min(1).max(512).optional(),
});
export type CursorQuery = z.infer<typeof cursorQuery>;

const isRefusal = (value: unknown): value is Refusal =>
  typeof value === 'object' && value !== null && 'refused' in value;

/** The method's success value, or the refusal the error filter renders through the table. */
export function served<T>(result: T | Refusal): T {
  if (!isRefusal(result)) {
    return result;
  }
  if (result.refused === 'maximum_changed') {
    throw new RefusalError(result.refused, { maximum: result.maximum });
  }
  if (result.refused === 'daily_steps_used_up') {
    throw new RefusalError(result.refused, { until: result.until });
  }
  throw new RefusalError(result.refused);
}

/** Pulls only while the socket accepts bytes, so a slow reader never buffers here. */
export function messages<T>(
  items: AsyncIterable<T>,
  data: (item: T) => string | object,
  connection: {
    response: Response;
    abort: AbortController;
    stillCurrent: () => Promise<boolean>;
  },
): Observable<MessageEvent> {
  const { response, abort, stillCurrent } = connection;
  return new Observable((subscriber) => {
    void (async () => {
      for await (const item of items) {
        if (!(await stillCurrent())) {
          break;
        }
        subscriber.next({ data: data(item) });
        if (response.writableNeedDrain) {
          await once(response, 'drain', { signal: abort.signal }).catch(
            () => undefined,
          );
        }
      }
      subscriber.complete();
    })().catch(() => {
      if (!subscriber.closed) {
        subscriber.complete();
      }
    });
    return () => {
      abort.abort();
    };
  });
}

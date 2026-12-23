import { once } from 'node:events';
import type { MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';

/** One open event stream of one request. */
export class EventStream {
  constructor(
    private readonly connection: Readonly<{
      response: Response;
      abort: AbortController;
      stillCurrent: () => Promise<boolean>;
    }>,
  ) {}

  /** Pulls only while the socket accepts bytes, so a slow reader never buffers here. */
  messages<T>(
    items: AsyncIterable<T>,
    data: (item: T) => string | object,
  ): Observable<MessageEvent> {
    const { response, abort, stillCurrent } = this.connection;
    return new Observable((subscriber) => {
      void (async () => {
        for await (const item of items) {
          if (!(await stillCurrent())) {
            // Leaving closes the source, which may only return once its signal has fired.
            abort.abort();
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
}

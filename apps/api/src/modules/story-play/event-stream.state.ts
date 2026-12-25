import { once } from 'node:events';
import type { MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';

/**
 * A comment is no event to a browser. It sends the headers of a stream that has sent nothing
 * yet: without them the answer is not an event stream, and a browser would not reconnect.
 */
const STREAM_END: MessageEvent = { comment: '' };

/** One open event stream of one request, which its route has already authorized. */
export class EventStream {
  constructor(
    private readonly connection: Readonly<{
      response: Response;
      abort: AbortController;
      /** Fires when the process begins to drain: its response would never finish by itself. */
      drain: AbortSignal;
      stillCurrent: () => Promise<boolean>;
    }>,
  ) {}

  /** Pulls only while the socket accepts bytes, so a slow reader never buffers here. */
  messages<T>(
    items: AsyncIterable<T>,
    data: (item: T) => string | object,
  ): Observable<MessageEvent> {
    const { response, abort, drain, stillCurrent } = this.connection;
    return new Observable((subscriber) => {
      const end = () => {
        subscriber.next(STREAM_END);
        subscriber.complete();
      };
      subscriber.add(() => {
        drain.removeEventListener('abort', end);
        abort.abort();
      });
      if (drain.aborted) {
        end();
        return;
      }
      drain.addEventListener('abort', end, { once: true });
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
    });
  }
}

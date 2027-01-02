import { once } from 'node:events';
import type { MessageEvent } from '@nestjs/common';
import type { ListenerEnd } from '@offscreen/cache';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import type {
  StreamEnd,
  StreamFiguresClient,
  StreamKind,
} from './stream-figures.client.js';

/** Policy (API-143): how long a connection may take nothing. */
const UNREAD_LIMIT_MS = 30_000;

/** Policy (API-144): the shortest and longest wait before a browser connects again. */
const RETURN_WAIT_MS = { shortest: 1_000, longest: 10_000 } as const;

/** What a source's own reason for ending counts as. */
const SOURCE_ENDS: Record<ListenerEnd, StreamEnd> = {
  left: 'reader_left',
  refused: 'not_allowed',
  unanswered: 'no_answer',
};

/** One open event stream of one request, which its route has already authorized. */
export class EventStream {
  constructor(
    private readonly connection: Readonly<{
      response: Response;
      abort: AbortController;
      /** Fires when the process begins to drain: its response would never finish by itself. */
      drain: AbortSignal;
      figures: StreamFiguresClient;
      kind: StreamKind;
    }>,
  ) {}

  /**
   * Pulls only while the socket accepts bytes, so a slow reader never buffers here, and a source
   * that looks at a right before each item looks right before it is sent.
   * The stream counts as open while it is subscribed, and its end once, by what came first.
   */
  messages<T>(
    items: AsyncIterable<T, ListenerEnd | undefined>,
    data: (item: T) => string | object,
  ): Observable<MessageEvent> {
    const { abort, drain, figures, kind } = this.connection;
    return new Observable((subscriber) => {
      const ended = figures.opened(kind);
      const end = (why: StreamEnd) => {
        ended(why);
        subscriber.complete();
      };
      const stop = () => {
        end('stopping');
      };
      subscriber.add(() => {
        // Closed by nothing of ours: the reader has gone.
        ended('reader_left');
        drain.removeEventListener('abort', stop);
        abort.abort();
      });
      // No data, so no page takes it for a message.
      subscriber.next({ retry: this.drawReturnWait() });
      if (drain.aborted) {
        stop();
        return;
      }
      drain.addEventListener('abort', stop, { once: true });
      void this.release(items, ended, (item) => {
        subscriber.next({ data: data(item) });
      }).then(
        () => {
          subscriber.complete();
        },
        () => {
          ended(abort.signal.aborted ? 'reader_left' : 'source_failed');
          if (!subscriber.closed) {
            subscriber.complete();
          }
        },
      );
    });
  }

  /** Drawn for each stream, so pages that lost the same process do not return together. */
  private drawReturnWait(): number {
    const { shortest, longest } = RETURN_WAIT_MS;
    return Math.round(shortest + Math.random() * (longest - shortest));
  }

  /** Each item of the source, and the next only once the socket has room. */
  private async release<T>(
    items: AsyncIterable<T, ListenerEnd | undefined>,
    ended: (why: StreamEnd) => void,
    send: (item: T) => void,
  ): Promise<void> {
    for await (const item of this.follow(items, ended)) {
      send(item);
      if (this.connection.response.writableNeedDrain) {
        await this.waitForRoom();
      }
    }
  }

  /** Until the socket takes more or its reader is gone; one that takes nothing is cut off. */
  private async waitForRoom(): Promise<void> {
    const { response, abort } = this.connection;
    const cutOff = setTimeout(() => {
      abort.abort();
      response.destroy();
    }, UNREAD_LIMIT_MS);
    cutOff.unref();
    await once(response, 'drain', { signal: abort.signal }).catch(
      () => undefined,
    );
    clearTimeout(cutOff);
  }

  /** The items of the source; when it ends by itself, why it did is counted. */
  private async *follow<T>(
    items: AsyncIterable<T, ListenerEnd | undefined>,
    ended: (why: StreamEnd) => void,
  ): AsyncGenerator<T> {
    const why = yield* items;
    const unsaid = this.connection.abort.signal.aborted
      ? 'reader_left'
      : 'source_failed';
    ended(why ? SOURCE_ENDS[why] : unsaid);
  }
}

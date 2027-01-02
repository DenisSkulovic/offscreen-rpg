import { once } from 'node:events';
import type { MessageEvent } from '@nestjs/common';
import type { ListenerEnd } from '@offscreen/cache';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import type { SessionCheckService } from '../auth/session-check.service.js';
import type {
  StreamEnd,
  StreamFiguresClient,
  StreamKind,
} from './stream-figures.client.js';

/**
 * A comment is no event to a browser. It sends the headers of a stream that has sent nothing
 * yet: without them the answer is not an event stream, and a browser would not reconnect.
 */
const STREAM_END: MessageEvent = { comment: '' };

/** Policy (API-99): the time between two looks at the session of an open stream. */
const SESSION_CHECK_MS = 15_000;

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
      session: ReturnType<SessionCheckService['recheck']>;
      figures: StreamFiguresClient;
      kind: StreamKind;
    }>,
  ) {}

  /**
   * Pulls only while the socket accepts bytes, so a slow reader never buffers here. The session is
   * looked at before each item, and in intervals, so that a quiet stream ends with it too.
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
        subscriber.next(STREAM_END);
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
      if (drain.aborted) {
        stop();
        return;
      }
      drain.addEventListener('abort', stop, { once: true });
      const sessionCheck = setInterval(() => {
        this.lookAtSession().then(
          (refused) => {
            if (refused) {
              end(refused);
            }
          },
          () => {
            end('no_answer');
          },
        );
      }, SESSION_CHECK_MS);
      sessionCheck.unref();
      subscriber.add(() => {
        clearInterval(sessionCheck);
      });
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

  /** Each item of the source while the session stands, and the next only once the socket has room. */
  private async release<T>(
    items: AsyncIterable<T, ListenerEnd | undefined>,
    ended: (why: StreamEnd) => void,
    send: (item: T) => void,
  ): Promise<void> {
    const { response, abort } = this.connection;
    for await (const item of this.follow(items, ended)) {
      const refused = await this.lookAtSession();
      if (refused) {
        ended(refused);
        // Leaving closes the source, which may only return once its signal has fired.
        abort.abort();
        break;
      }
      send(item);
      if (response.writableNeedDrain) {
        await once(response, 'drain', { signal: abort.signal }).catch(
          () => undefined,
        );
      }
    }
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

  /** Why the session no longer lets the stream run; nothing while it stands. */
  private async lookAtSession(): Promise<StreamEnd | undefined> {
    try {
      const found = await this.connection.session();
      if (found === 'current') {
        return undefined;
      }
      return found === 'unavailable' ? 'no_answer' : 'not_allowed';
    } catch {
      return 'no_answer';
    }
  }
}

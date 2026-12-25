import {
  Injectable,
  type BeforeApplicationShutdown,
  type CallHandler,
  type ExecutionContext,
  type MessageEvent,
  type NestInterceptor,
} from '@nestjs/common';
import { SSE_METADATA } from '@nestjs/common/constants';
import {
  BehaviorSubject,
  concatWith,
  defer,
  EMPTY,
  filter,
  of,
  takeUntil,
  type Observable,
} from 'rxjs';

/**
 * A comment is no event to a browser. It sends the headers of a stream that has sent nothing
 * yet: without them the answer is not an event stream, and a browser would not reconnect.
 */
const STREAM_END: MessageEvent = { comment: '' };

/**
 * Ends every `@Sse()` stream when the drain begins (API-65): a stream's response never finishes
 * by itself, so the drain would wait for it until its deadline. Registered as an interceptor,
 * so that no controller has to take part.
 */
@Injectable()
export class EventStreamDrain
  implements NestInterceptor, BeforeApplicationShutdown
{
  private readonly draining = new BehaviorSubject(false);

  /** Runs before Nest stops the HTTP server. */
  beforeApplicationShutdown(): void {
    this.draining.next(true);
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!Reflect.getMetadata(SSE_METADATA, context.getHandler())) {
      return next.handle();
    }
    return next
      .handle()
      .pipe(
        takeUntil(this.draining.pipe(filter(Boolean))),
        concatWith(defer(() => (this.draining.value ? of(STREAM_END) : EMPTY))),
      );
  }
}

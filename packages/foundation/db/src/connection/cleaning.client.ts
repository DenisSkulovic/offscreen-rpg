import { Client } from 'pg';
import type { ClientConfig } from 'pg';

import {
  cleanStatementError,
  markConnectionLost,
} from './statement-error.rules.js';

/** A function of pg's or of its caller's, whose parameters this file only passes on. */
type Listener = (...args: unknown[]) => unknown;

/** pg's client, whose every failed query gives the cleaned error, however it was asked (DB-67). */
export class CleaningClient extends Client {
  constructor(
    config?: ClientConfig,
    private readonly keepRaised = false,
  ) {
    super(config);
    // Set on the client, not overridden: an override cannot declare all forms of pg's `query`.
    Reflect.set(this, 'query', (...args: unknown[]) => this.runQuery(args));
  }

  /** pg tells of a connection that ended by itself in an `error` event (DB-71). */
  override emit(event: string | symbol, ...args: unknown[]): boolean {
    if (event === 'error') {
      markConnectionLost(args[0]);
    }
    return super.emit(event, ...args);
  }

  /** pg's `query`, read at each call, so that instrumentation that wraps it still runs. */
  private runQuery(args: unknown[]): unknown {
    const query: unknown = Reflect.get(Client.prototype, 'query');
    if (typeof query !== 'function') {
      throw new TypeError('pg has no query');
    }
    const answer: unknown = Reflect.apply(query, this, this.listening(args));
    return answer instanceof Promise
      ? answer.catch((error: unknown) => {
          throw this.clean(error);
        })
      : answer;
  }

  /** The arguments with every way to hear of a failure made to hear the cleaned one. */
  private listening(args: unknown[]): unknown[] {
    const [asked, ...rest] = args;
    if (typeof asked === 'object' && asked !== null) {
      // A submittable, such as a `Query` or a cursor, is told of a failure by `handleError`.
      if ('handleError' in asked && this.isListener(asked.handleError)) {
        this.cleanHandler(asked, asked.handleError);
        return args;
      }
      if ('callback' in asked && this.isListener(asked.callback)) {
        const callback = this.cleanCallback(asked.callback);
        return [{ ...asked, callback }, ...rest];
      }
    }
    return args.map((arg) =>
      this.isListener(arg) ? this.cleanCallback(arg) : arg,
    );
  }

  private isListener(value: unknown): value is Listener {
    return typeof value === 'function';
  }

  private cleanHandler(submittable: object, handle: Listener): void {
    Reflect.set(
      submittable,
      'handleError',
      (error: unknown, connection: unknown) => {
        Reflect.apply(handle, submittable, [this.clean(error), connection]);
      },
    );
  }

  private cleanCallback(callback: Listener) {
    return (error: unknown, result: unknown): void => {
      Reflect.apply(callback, undefined, [
        error === null || error === undefined ? error : this.clean(error),
        result,
      ]);
    };
  }

  private clean(error: unknown): Error {
    return cleanStatementError(error, this.keepRaised);
  }
}

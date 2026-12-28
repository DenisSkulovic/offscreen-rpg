import type { Logger } from '@offscreen/observability';
import { createAuthMiddleware } from 'better-auth/api';

/** The one value the sign-in page reads as a sign-in that was not completed. */
const FAILED = 'signin';
// The SDK's own codes, read off its redirect: a store it could not ask, and a user it could not store.
const LOOKUP_FAILED = 'internal_server_error';
const USER_NOT_STORED = 'unable_to_create_user';

/** What the instance answers when a sign-in callback fails. */
export class FailedCallbackClient {
  constructor(
    private readonly origin: string,
    private readonly logger: Pick<Logger, 'error'>,
  ) {}

  /** Runs after each operation; only a callback that redirects without a session has failed. */
  createHook(): ReturnType<typeof createAuthMiddleware> {
    return createAuthMiddleware(async (context) => {
      await Promise.resolve();
      const location = context.context.responseHeaders?.get('location');
      if (
        context.path !== '/callback/:id' ||
        context.context.newSession !== null ||
        location === null ||
        location === undefined
      ) {
        return;
      }
      const address = new URL(location, this.origin);
      this.report(
        address.searchParams.getAll('error').at(-1),
        context.query?.error,
      );
      // A sign-in never leads to another site, whatever address its start stored.
      const back =
        address.origin === this.origin
          ? address
          : new URL('/sign-in', this.origin);
      back.searchParams.delete('error_description');
      back.searchParams.set('error', FAILED);
      throw context.redirect(back.toString());
    });
  }

  /** A code that the request itself carried is the caller's word, not a failure of the store. */
  private report(code: string | undefined, sent: unknown): void {
    if (code === sent) {
      return;
    }
    if (code === LOOKUP_FAILED) {
      // The SDK has swallowed the store's error, so the host gets one of our own (AN-16).
      throw new Error('the store could not be asked during a sign-in');
    }
    if (code === USER_NOT_STORED) {
      this.logger.error({}, 'sign-in failed: the new user was not stored');
    }
  }
}

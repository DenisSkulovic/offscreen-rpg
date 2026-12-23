import { ApiError } from '@offscreen/web-http';

const REFUSALS: Readonly<Record<string, string>> = {
  already_subscribed: 'You already have a membership.',
  no_customer: 'There is no membership to manage yet.',
  retry_later: 'The payment service did not answer. Try again in a moment.',
};

/** What the participant is told when Subscribe or Manage membership fails (BLW-4). */
export function refusalText(error: unknown): string {
  return (
    REFUSALS[error instanceof ApiError ? error.code : ''] ??
    'Something went wrong. Try again.'
  );
}

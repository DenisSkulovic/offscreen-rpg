import { ApiError } from '@offscreen/web-http';
import type { PaymentPage } from './queries';

const REFUSALS: Readonly<Record<string, string>> = {
  already_subscribed: 'You already have a membership.',
  no_customer: 'There is no membership to manage yet.',
  membership_ending:
    'Your earlier membership is still being ended. You can subscribe again in a few minutes.',
  retry_later: 'The payment service did not answer. Try again in a moment.',
  billing_failed:
    'The payment service refused to open its page. Try again later.',
};

/** True also for a paying member, and for one who paid in another tab. */
const UNKNOWN: Readonly<Record<PaymentPage, string>> = {
  checkout:
    'We got no clear answer, so we do not know whether a checkout was started. Starting one charges nothing by itself.',
  portal:
    'We got no clear answer, so the page that manages your membership did not open. Opening it changes nothing. You can try again.',
};

/** What the person is told when Subscribe or Manage membership fails (BLW-22, BLW-23). */
export function refusalText(page: PaymentPage, error: Error): string {
  return REFUSALS[error instanceof ApiError ? error.code : ''] ?? UNKNOWN[page];
}

/** Whether a button was refused because there is nothing to press for a few minutes (BLW-37). */
export const isBeingEnded = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'membership_ending';

/** Whether a failed read says that billing is not configured (BLW-15). */
export const isUnavailable = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'not_available';

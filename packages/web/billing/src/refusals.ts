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
    'We got no clear answer, so we do not know whether the payment page was opened. Nothing is paid until you confirm it there, so you can try again.'
  );
}

/** Whether a failed read says that billing is not configured (BLW-3). */
export const isUnavailable = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'not_available';

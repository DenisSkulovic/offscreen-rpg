import { returnDestination } from './return-destination';

const PATH = '/sign-in';
const HOME = '/home';
const FAILED = 'signin';

export interface SignInAddress {
  /** Whether the visitor comes back from a provider sign-in that failed. */
  failed: boolean;
  /** Where the visitor goes once signed in. */
  destination: string;
}

/** What the sign-in page's query says. A parameter given more than once arrives as an array and counts as not given. */
export function readSignInAddress(
  query: Record<string, string | string[] | undefined>,
): SignInAddress {
  const { error, returnTo } = query;
  const accepted =
    typeof returnTo === 'string' ? returnDestination(returnTo) : undefined;
  return { failed: error === FAILED, destination: accepted ?? HOME };
}

/** Where a failed provider sign-in comes back to: the notice, and the same destination. */
export function failedSignInAddress(destination: string): string {
  const query = new URLSearchParams({ error: FAILED, returnTo: destination });
  return `${PATH}?${query.toString()}`;
}

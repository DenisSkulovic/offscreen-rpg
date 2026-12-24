export interface BillingAddress {
  /** Opened from the payment pages, so the membership may have changed there. */
  returned: boolean;
}

/** What the membership page's query says. A parameter given more than once arrives as an array and counts as not given. */
export function readBillingAddress(
  query: Record<string, string | string[] | undefined>,
): BillingAddress {
  return { returned: query.checkout === 'returned' };
}

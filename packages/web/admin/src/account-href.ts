/** The address of one account's page. */
export const accountHref = (userId: string): string =>
  `/control/${encodeURIComponent(userId)}`;

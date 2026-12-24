/* The addresses of Control's pages. */

/** One account's page. */
export const accountHref = (userId: string): string =>
  `/control/${encodeURIComponent(userId)}`;

/** The filter in the list page's query; empty when there is none. */
export const readFilter = (query: URLSearchParams): string =>
  query.get('filter') ?? '';

/** The list page's address with another filter. */
export function withFilter(href: string, filter: string): string {
  const url = new URL(href);
  if (filter === '') {
    url.searchParams.delete('filter');
  } else {
    url.searchParams.set('filter', filter);
  }
  return url.href;
}

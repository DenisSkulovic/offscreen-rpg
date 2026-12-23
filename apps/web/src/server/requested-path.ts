import 'server-only';

/** The request header that carries the page the browser asked for to Web's server (WEB-57). */
export const REQUESTED_PATH_HEADER = 'x-storyhand-requested-path';

/** Next's own client-navigation parameter, which is not part of the page the person asked for. */
const FRAMEWORK_PARAMETER = '_rsc';

/** The requested path and query, without the framework's own request parameter. */
export function requestedPath(url: {
  readonly pathname: string;
  readonly search: string;
}): string {
  const query = new URLSearchParams(url.search);
  query.delete(FRAMEWORK_PARAMETER);
  const search = query.toString();
  return search === '' ? url.pathname : `${url.pathname}?${search}`;
}

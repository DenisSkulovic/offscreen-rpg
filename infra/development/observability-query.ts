// The one read an agent or developer makes of this checkout's telemetry (OBG-38): the backend URL,
// inside the group, for a query. Prints the URL for dev-actions.sh to fetch; reads no credential.
import process from 'node:process';

const DAY_SECONDS = 24 * 60 * 60;
const USAGE =
  'usage: dev.sh service observability query <logs|traces|trace|metrics> <expression>';

const since = () => Math.floor(Date.now() / 1000) - DAY_SECONDS;
const url = (base: string, parameters: Record<string, string>) =>
  `${base}?${new URLSearchParams(parameters).toString()}`;

const QUERIES: Readonly<
  Record<string, (expression: string) => string | undefined>
> = {
  logs: (query) =>
    url('http://loki:3100/loki/api/v1/query_range', {
      query,
      since: '24h',
      direction: 'backward',
      limit: '200',
    }),
  traces: (q) =>
    url('http://tempo:3200/api/search', {
      q,
      start: String(since()),
      end: String(Math.ceil(Date.now() / 1000)),
      limit: '50',
    }),
  trace: (id) =>
    /^[0-9a-f]{32}$/.test(id)
      ? `http://tempo:3200/api/traces/${id}`
      : undefined,
  metrics: (query) => url('http://localhost:9090/api/v1/query', { query }),
};

/** The address inside the group for one query; nothing for a query that is not one of these. */
export const queryUrl = (
  kind: string,
  expression: string,
): string | undefined =>
  expression !== '' && Object.hasOwn(QUERIES, kind)
    ? QUERIES[kind]?.(expression)
    : undefined;

if (import.meta.main) {
  const [verb, kind = '', expression = '', ...rest] = process.argv.slice(2);
  const target =
    verb === 'url' && rest.length === 0
      ? queryUrl(kind, expression)
      : undefined;
  if (target === undefined) {
    console.error(USAGE);
    process.exit(1);
  }
  process.stdout.write(target);
}

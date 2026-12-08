/* global process, console */
import { readFileSync } from 'node:fs';
const o = JSON.parse(readFileSync(`out/${process.argv[2]}.json`));
for (const c of o.cases) {
  const s = c.spans.filter((x) => x.kind === 'SERVER')[0];
  const m = c.metrics
    .filter((x) => x.name === 'http.server.request.duration')
    .flatMap((x) => x.points);
  console.log(
    c.name,
    c.status,
    '| span',
    s
      ? `"${s.name}" st=${s.status.code} route=${s.attributes['http.route']} code=${s.attributes['http.response.status_code']}`
      : '-',
    `(+${c.spans.length - (s ? 1 : 0)} other)`,
    '| metric',
    m.map((p) => `${p.count}x ${JSON.stringify(p.attributes)}`).join(';') ||
      '-',
    '| logs',
    c.logs
      .map(
        (l) =>
          `${l.body}:${l.traceId ? (l.traceId === c.sentTraceId ? 'CALLER-ID' : 'new-id') + '/' + l.traceFlags : 'no-id'}`,
      )
      .join(', '),
  );
}

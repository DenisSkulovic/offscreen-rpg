// Whether this checkout's observability group is ready (infra/platform/observability/dev/
// REQUIREMENTS.md, OBG-20), seen from the host through Grafana, its only published HTTP port:
//
//   node observability-group.ts ready <grafana-port> <grafana-env-file>
//
// prints `ready`, or `not ready: <members>` and exits 1 when the start bound passes. Ownership is
// compose-members.ts's.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { messageOf } from './errors.ts';

const DATA_SOURCES = {
  prometheus: 'offscreen-metrics',
  loki: 'offscreen-logs',
  tempo: 'offscreen-traces',
};
// How long `up` waits for the group to answer as ready.
const START_BOUND_MS = 120_000;

const GrafanaHealth = z.object({ database: z.string() });
const DataSourceHealth = z.object({ status: z.string() });
/** A Prometheus answer: one value for each series, as `[time, value]`. */
const Series = z.object({
  data: z.object({
    result: z.array(z.object({ value: z.tuple([z.number(), z.string()]) })),
  }),
});

/** Grafana as its administrator sees it, on this machine. */
interface Grafana {
  readonly port: string;
  readonly password: string;
}

/** What Grafana answers in this shape; nothing when it does not. */
async function ask<T>(
  { port, password }: Grafana,
  path: string,
  shape: z.ZodType<T>,
): Promise<T | undefined> {
  const login = Buffer.from(`admin:${password}`).toString('base64');
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
      headers: { authorization: `Basic ${login}` },
      signal: AbortSignal.timeout(5_000),
    });
    return response.ok ? shape.parse(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

/** The members that do not answer as ready now. */
async function notReady(grafana: Grafana): Promise<string[]> {
  const health = await ask(grafana, 'health', GrafanaHealth);
  if (health?.database !== 'ok') {
    return ['grafana', 'prometheus', 'loki', 'tempo', 'collector'];
  }
  const missing: string[] = [];
  for (const [member, uid] of Object.entries(DATA_SOURCES)) {
    const path = `datasources/uid/${uid}/health`;
    const result = await ask(grafana, path, DataSourceHealth);
    if (result?.status !== 'OK') {
      missing.push(member);
    }
  }
  const query = encodeURIComponent('up{job="collector"}');
  const up = await ask(
    grafana,
    `datasources/proxy/uid/offscreen-metrics/api/v1/query?query=${query}`,
    Series,
  );
  if (up?.data.result[0]?.value[1] !== '1') {
    missing.push('collector');
  }
  return missing;
}

/** Resolves when Grafana, its data sources and the Collector answer; otherwise throws naming them. */
export async function waitUntilReady({
  timeoutMs = START_BOUND_MS,
  ...grafana
}: Grafana & { readonly timeoutMs?: number }): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let missing = await notReady(grafana);
  while (missing.length > 0 && Date.now() < deadline) {
    await sleep(2_000);
    missing = await notReady(grafana);
  }
  if (missing.length > 0) {
    throw new Error(`not ready: ${missing.join(', ')}`);
  }
}

/** The administrator password from the group's private environment file. */
function passwordFrom(file: string): string {
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith('GF_SECURITY_ADMIN_PASSWORD='));
  if (!line) {
    throw new Error('GF_SECURITY_ADMIN_PASSWORD is missing');
  }
  return line.slice('GF_SECURITY_ADMIN_PASSWORD='.length);
}

if (import.meta.main) {
  const [command, port = '', file, ...rest] = process.argv.slice(2);
  if (command !== 'ready' || !/^\d+$/.test(port) || !file || rest.length > 0) {
    process.stderr.write(
      'usage: observability-group.ts ready <grafana-port> <grafana-env-file>\n',
    );
    process.exit(2);
  }
  try {
    await waitUntilReady({ port, password: passwordFrom(file) });
    process.stdout.write('ready\n');
  } catch (error) {
    process.stdout.write(`${messageOf(error)}\n`);
    process.exit(1);
  }
}

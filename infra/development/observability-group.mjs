// Whether this checkout's observability group is ready (infra/platform/observability/dev/
// REQUIREMENTS.md, OBG-20), seen from the host through Grafana, its only published HTTP port:
//
//   node observability-group.mjs ready <grafana-port> <grafana-env-file>
//
// prints `ready`, or `not ready: <members>` and exits 1 when the start bound passes. Ownership is
// compose-members.mjs's.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DATA_SOURCES = {
  prometheus: 'offscreen-metrics',
  loki: 'offscreen-logs',
  tempo: 'offscreen-traces',
};
// How long `up` waits for the group to answer as ready.
export const START_BOUND_MS = 120_000;

async function answers(url, authorization) {
  try {
    const response = await fetch(url, {
      headers: { authorization },
      signal: AbortSignal.timeout(5_000),
    });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

/** The members that do not answer as ready now. */
async function notReady(port, password) {
  const base = `http://127.0.0.1:${port}`;
  const authorization = `Basic ${Buffer.from(`admin:${password}`).toString('base64')}`;
  const health = await answers(`${base}/api/health`, authorization);
  if (health?.database !== 'ok') {
    return ['grafana', 'prometheus', 'loki', 'tempo', 'collector'];
  }
  const missing = [];
  for (const [member, uid] of Object.entries(DATA_SOURCES)) {
    const result = await answers(
      `${base}/api/datasources/uid/${uid}/health`,
      authorization,
    );
    if (result?.status !== 'OK') missing.push(member);
  }
  const query = encodeURIComponent('up{job="collector"}');
  const up = await answers(
    `${base}/api/datasources/proxy/uid/offscreen-metrics/api/v1/query?query=${query}`,
    authorization,
  );
  if (up?.data?.result?.[0]?.value?.[1] !== '1') missing.push('collector');
  return missing;
}

/** Resolves when Grafana, its data sources and the Collector answer; otherwise throws naming them. */
export async function waitUntilReady({
  port,
  password,
  timeoutMs = START_BOUND_MS,
}) {
  const deadline = Date.now() + timeoutMs;
  let missing = await notReady(port, password);
  while (missing.length > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    missing = await notReady(port, password);
  }
  if (missing.length > 0) {
    throw new Error(`not ready: ${missing.join(', ')}`);
  }
}

/** The administrator password from the group's private environment file. */
function passwordFrom(file) {
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith('GF_SECURITY_ADMIN_PASSWORD='));
  if (!line) throw new Error('GF_SECURITY_ADMIN_PASSWORD is missing');
  return line.slice('GF_SECURITY_ADMIN_PASSWORD='.length);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, port, file, ...rest] = process.argv.slice(2);
  if (
    command !== 'ready' ||
    !/^\d+$/.test(port ?? '') ||
    !file ||
    rest.length > 0
  ) {
    process.stderr.write(
      'usage: observability-group.mjs ready <grafana-port> <grafana-env-file>\n',
    );
    process.exit(2);
  }
  try {
    await waitUntilReady({ port: Number(port), password: passwordFrom(file) });
    process.stdout.write('ready\n');
  } catch (error) {
    process.stdout.write(`${error.message}\n`);
    process.exit(1);
  }
}

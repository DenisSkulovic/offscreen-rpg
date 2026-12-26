// What `pnpm dev:service phoenix` and the Worker's tracing activation need beyond Compose
// (infra/platform/observability/phoenix/REQUIREMENTS.md, OBP-8, OBP-11 and OBP-18), seen from the host through
// the relay's loopback port:
//
//   node phoenix.ts ready <port>
//     prints `ready` once Phoenix answers, or `not ready` and exits 1 when the start bound passes;
//   node phoenix.ts accepts <port>
//     with the ingest key in PHOENIX_API_KEY: exits 0 when Phoenix accepts it, otherwise prints
//     `refused` (Phoenix rejected the key) or `unreachable` and exits 1.
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

// How long `up` and `restart` wait for Phoenix to answer.
const START_BOUND_MS = 60_000;
const ATTEMPT_MS = 3_000;

async function status(
  url: string,
  headers: Record<string, string> = {},
): Promise<number | undefined> {
  try {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(ATTEMPT_MS),
    });
    await response.arrayBuffer();
    return response.status;
  } catch {
    return undefined;
  }
}

async function ready(port: string): Promise<boolean> {
  const deadline = Date.now() + START_BOUND_MS;
  while (Date.now() < deadline) {
    if (
      (await status(`http://127.0.0.1:${port}/arize_phoenix_version`)) === 200
    ) {
      return true;
    }
    await sleep(1_000);
  }
  return false;
}

async function accepts(
  port: string,
  key: string,
): Promise<'accepted' | 'refused' | 'unreachable'> {
  const answer = await status(`http://127.0.0.1:${port}/v1/projects?limit=1`, {
    authorization: `Bearer ${key}`,
  });
  if (answer === 200) {
    return 'accepted';
  }
  return answer === 401 || answer === 403 ? 'refused' : 'unreachable';
}

async function reportReady(port: string): Promise<number> {
  const ok = await ready(port);
  process.stdout.write(ok ? 'ready\n' : 'not ready\n');
  return ok ? 0 : 1;
}

async function reportAccepted(port: string): Promise<number> {
  const key = process.env.PHOENIX_API_KEY;
  if (!key) {
    return usage();
  }
  const answer = await accepts(port, key);
  if (answer === 'accepted') {
    return 0;
  }
  process.stdout.write(`${answer}\n`);
  return 1;
}

async function main([
  command,
  port = '',
  ...rest
]: readonly string[]): Promise<number> {
  if (!/^\d+$/.test(port) || rest.length > 0) {
    return usage();
  }
  if (command === 'ready') {
    return reportReady(port);
  }
  return command === 'accepts' ? reportAccepted(port) : usage();
}

function usage(): number {
  process.stderr.write(
    'usage: phoenix.ts ready <port> | PHOENIX_API_KEY=<key> phoenix.ts accepts <port>\n',
  );
  return 2;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}

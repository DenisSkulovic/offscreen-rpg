// A receiver of exported traces on this machine: it keeps the bytes of every request (SP-483).
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { startAgentTracing } from '@offscreen/observability/agent-tracing';
import type { AttemptRecord } from '../../src/story/attempt-end.types.js';

type Vocabulary = Parameters<typeof startAgentTracing>[0]['vocabulary'];

/** What the real tracer sends of these records, and what it complains of. */
export async function exportedBytes(
  vocabulary: Vocabulary,
  records: readonly AttemptRecord[],
): Promise<{ readonly bytes: string; readonly diagnostics: string[] }> {
  const received: Buffer[] = [];
  const server = createServer((request, response) => {
    request.on('data', (chunk: Buffer) => void received.push(chunk));
    request.on('end', () => response.writeHead(200).end());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  const diagnostics: string[] = [];
  const tracing = startAgentTracing({
    endpoint: `http://127.0.0.1:${String(address.port)}/v1/traces`,
    apiKey: 'test-key',
    serviceName: 'story-play',
    projectName: 'story-play-tests',
    vocabulary,
    onDiagnostic: (code) => diagnostics.push(code),
  });
  for (const record of records) {
    tracing?.record(record);
  }
  await tracing?.shutdown();
  server.close();
  server.closeAllConnections();
  return { bytes: Buffer.concat(received).toString('latin1'), diagnostics };
}
